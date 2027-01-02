// POST /api/auth/reset-request — ask for a password-reset code.
// Body: { email }. Email codes only, in v1 (Tiara, Jan 1, 2027).
// Always answers the same way, whether or not an account exists for that
// email — so nobody can probe which emails have accounts. When an account
// does exist, a 6-digit code is made (single-use, 15 minutes, 5 tries) and
// emailed to them. The code is stored hashed, like a session token.
// Rate limits: 5 requests / 10 min per address, 3 / 10 min per email.
import {
  json,
  err,
  readJson,
  getClientIp,
  validEmail,
  ensureSchema,
  checkRateLimit,
} from '../_lib/auth.js';
import { sendEmail } from '../_lib/email.js';
import { makeResetCode, hashResetCode, RESET_CODE_TTL_MS } from '../_lib/reset.js';

const SAME_ANSWER =
  'If an account exists for that email, a code is on its way. It works for 15 minutes.';

export async function onRequestPost({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const ipRl = await checkRateLimit(db, `resetreq:${getClientIp(request)}`, 5, 10 * 60 * 1000);
    if (!ipRl.allowed) return err('Too many tries. Try again in a few minutes.', 429);

    const body = await readJson(request);
    const email = String(body.email || '').trim().toLowerCase();
    if (!validEmail(email)) return json({ ok: true, message: SAME_ANSWER });

    const emailRl = await checkRateLimit(db, `resetreq-email:${email}`, 3, 10 * 60 * 1000);
    if (!emailRl.allowed) return json({ ok: true, message: SAME_ANSWER });

    const user = await db
      .prepare('SELECT id, display_name FROM users WHERE email = ?')
      .bind(email)
      .first();
    if (!user) return json({ ok: true, message: SAME_ANSWER });

    const now = Date.now();
    // One live code at a time: old ones die when a new one is asked for.
    await db
      .prepare('DELETE FROM password_resets WHERE user_id = ?')
      .bind(user.id)
      .run();
    const code = makeResetCode();
    const hash = await hashResetCode(code);
    await db
      .prepare(
        `INSERT INTO password_resets (id, user_id, code_hash, expires_at, attempts, used, created_at)
         VALUES (?, ?, ?, ?, 0, 0, ?)`,
      )
      .bind(crypto.randomUUID(), user.id, hash, now + RESET_CODE_TTL_MS, now)
      .run();

    const result = await sendEmail(env, {
      to: email,
      subject: 'Your Yenoh Tarot code',
      text:
        `Hi ${user.display_name} — here's your code to get back into your Yenoh Tarot account: ${code}\n\n` +
        `It works for 15 minutes, and only once. If you didn't ask for this, just ignore it — your account is fine.\n\n— Yenoh Tarot`,
    });
    // Local dev / tests: no sender is configured, so the code is logged for
    // the test harness — but ONLY when the dev flag is on. In production the
    // flag is never set, so codes never appear in any log.
    if (result.dev && env.DEV_LOG_CODES === '1') {
      console.log(`[dev reset-code] ${email} ${code}`);
    }
    return json({ ok: true, message: SAME_ANSWER });
  } catch (e) {
    if (e.message === 'Invalid JSON' || e.message === 'Body too large') {
      return err(e.message, 400);
    }
    return err('Something went wrong. Try again.', 500);
  }
}

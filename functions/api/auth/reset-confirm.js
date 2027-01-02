// POST /api/auth/reset-confirm — set the new password. Body:
// { email, code, new_password }.
// The code is used up here, so it works exactly once. Changing the password
// signs the account out everywhere else: every other session is deleted, so
// anyone who had the old password (or an old signed-in device) is out.
import {
  json,
  err,
  readJson,
  getClientIp,
  validEmail,
  ensureSchema,
  checkRateLimit,
  hashPassword,
  sha256Hex,
} from '../_lib/auth.js';
import { codeUsable } from '../_lib/reset.js';

export async function onRequestPost({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const rl = await checkRateLimit(db, `resetconfirm:${getClientIp(request)}`, 10, 10 * 60 * 1000);
    if (!rl.allowed) return err('Too many tries. Try again in a few minutes.', 429);

    const body = await readJson(request);
    const email = String(body.email || '').trim().toLowerCase();
    const code = String(body.code || '').trim();
    const newPassword = body.new_password || '';
    if (!validEmail(email) || !/^\d{6}$/.test(code)) {
      return err("That code isn't right or has expired.", 400);
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return err('Your new password needs at least 8 characters.', 400);
    }

    const user = await db
      .prepare('SELECT id FROM users WHERE email = ?')
      .bind(email)
      .first();
    if (!user) return err("That code isn't right or has expired.", 400);

    const row = await db
      .prepare(
        'SELECT * FROM password_resets WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
      )
      .bind(user.id)
      .first();
    if (!row || !codeUsable(row, Date.now())) {
      return err("That code isn't right or has expired.", 400);
    }
    const hash = await sha256Hex(code);
    if (hash !== row.code_hash) {
      await db
        .prepare('UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?')
        .bind(row.id)
        .run();
      return err("That code isn't right or has expired.", 400);
    }

    const iterations = parseInt(env.PASSWORD_ITERATIONS || '100000', 10) || 100000;
    const { hash: pwHash, salt } = await hashPassword(newPassword, env.PEPPER || '', iterations);
    const now = Date.now();
    await db
      .prepare(
        `UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?,
                         updated_at = ? WHERE id = ?`,
      )
      .bind(pwHash, salt, iterations, now, user.id)
      .run();
    // The code is used up, and every session is gone — signed out everywhere.
    await db.prepare('DELETE FROM password_resets WHERE user_id = ?').bind(user.id).run();
    await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();
    return json({ ok: true, message: 'Your password is changed. Sign in with your new one.' });
  } catch (e) {
    if (e.message === 'Invalid JSON' || e.message === 'Body too large') {
      return err(e.message, 400);
    }
    return err('Something went wrong. Try again.', 500);
  }
}

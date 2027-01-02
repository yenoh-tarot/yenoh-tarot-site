// POST /api/auth/reset-verify — is this code right? Body: { email, code }.
// A check only: it does not use the code up, so the visitor can try their
// code first and then choose a new password. Wrong codes count against the
// code (5 tries, then it dies). The answer is the same whether the email has
// no account, the code is wrong, or it has expired — so nothing leaks.
import {
  json,
  err,
  readJson,
  getClientIp,
  validEmail,
  ensureSchema,
  checkRateLimit,
  sha256Hex,
} from '../_lib/auth.js';
import { codeUsable } from '../_lib/reset.js';

async function findRow(db, email) {
  const user = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (!user) return null;
  return db
    .prepare(
      'SELECT * FROM password_resets WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
    )
    .bind(user.id)
    .first();
}

export async function onRequestPost({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const rl = await checkRateLimit(db, `resetverify:${getClientIp(request)}`, 10, 10 * 60 * 1000);
    if (!rl.allowed) return err('Too many tries. Try again in a few minutes.', 429);

    const body = await readJson(request);
    const email = String(body.email || '').trim().toLowerCase();
    const code = String(body.code || '').trim();
    if (!validEmail(email) || !/^\d{6}$/.test(code)) {
      return err("That code isn't right or has expired.", 400);
    }

    const row = await findRow(db, email);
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
    return json({ ok: true, valid: true });
  } catch (e) {
    if (e.message === 'Invalid JSON' || e.message === 'Body too large') {
      return err(e.message, 400);
    }
    return err('Something went wrong. Try again.', 500);
  }
}

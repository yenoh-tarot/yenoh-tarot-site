// POST /api/auth/phone — add or change the phone number on your account.
// Signed in only. The number is optional, and only ever used to help you
// get back into your account one day. In v1 it is stored for later: email
// codes are the only reset route, and no text is ever sent. Texting needs a
// paid SMS service, which Tiara has not approved — see README.md.
// Body: { phone } — an empty string removes the number.
import {
  json,
  err,
  readJson,
  getClientIp,
  ensureSchema,
  checkRateLimit,
  getSessionUser,
  publicUser,
} from '../_lib/auth.js';

// Keep it loose: an optional leading +, then 7–15 digits. Spaces, dashes,
// brackets and dots are stripped first.
export function normalizePhone(raw) {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).replace(/[\s\-().]/g, '');
  if (!cleaned) return null;
  if (!/^\+?\d{7,15}$/.test(cleaned)) return undefined;
  return cleaned;
}

export async function onRequestPost({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const session = await getSessionUser(db, request);
    if (!session) return err('Sign in first.', 401);

    const rl = await checkRateLimit(db, `phone:${getClientIp(request)}`, 20, 10 * 60 * 1000);
    if (!rl.allowed) return err('Too many tries. Try again in a few minutes.', 429);

    const body = await readJson(request);
    const phone = normalizePhone(body.phone);
    if (phone === undefined) {
      return err("That phone number doesn't look right.", 400);
    }
    await db
      .prepare('UPDATE users SET phone = ?, updated_at = ? WHERE id = ?')
      .bind(phone, Date.now(), session.user.id)
      .run();
    const user = await db
      .prepare('SELECT * FROM users WHERE id = ?')
      .bind(session.user.id)
      .first();
    return json({ ok: true, user: publicUser(user) });
  } catch (e) {
    if (e.message === 'Invalid JSON' || e.message === 'Body too large') {
      return err(e.message, 400);
    }
    return err('Something went wrong. Try again.', 500);
  }
}

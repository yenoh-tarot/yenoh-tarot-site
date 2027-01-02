// POST /api/auth/login — sign in to a Yenoh Tarot account.
// Body: { email, password, remember_me? }
// 200 { user } + session cookie. 401 for wrong email OR password (same message
// either way, so nobody can probe which emails have accounts).
// remember_me true (default when the checkbox is ticked): 30-day persistent
// cookie. remember_me false or absent: browser-session cookie + 12-hour
// server-side expiry.
import {
  json,
  err,
  readJson,
  getClientIp,
  validEmail,
  ensureSchema,
  checkRateLimit,
  hashPassword,
  verifyPassword,
  createSession,
  sessionCookie,
  publicUser,
} from '../_lib/auth.js';

export async function onRequestPost({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);

    const rl = await checkRateLimit(db, `login:${getClientIp(request)}`, 10, 10 * 60 * 1000);
    if (!rl.allowed) {
      return err('Too many sign-in tries from this address. Try again in a few minutes.', 429);
    }

    const body = await readJson(request);
    const email = String(body.email || '').trim().toLowerCase();
    const password = body.password || '';
    const remember = body.remember_me === true;
    if (!validEmail(email) || typeof password !== 'string' || !password) {
      return err('That email or password is not right.', 401);
    }

    const user = await db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
    const pepper = env.PEPPER || '';
    if (!user) {
      // Dummy hash so an unknown email costs the same time as a real check.
      await hashPassword(password, pepper, 100000);
      return err('That email or password is not right.', 401);
    }
    const ok = await verifyPassword(
      password, pepper, user.password_salt, user.password_hash, user.password_iterations,
    );
    if (!ok) return err('That email or password is not right.', 401);

    const token = await createSession(db, user.id, remember);
    return json({ user: publicUser(user) }, 200, {
      'Set-Cookie': sessionCookie(token, request, remember ? 30 * 24 * 60 * 60 : null),
    });
  } catch (e) {
    if (e.message === 'Invalid JSON' || e.message === 'Body too large') {
      return err(e.message, 400);
    }
    return err('Something went wrong signing you in. Try again.', 500);
  }
}

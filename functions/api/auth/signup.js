// POST /api/auth/signup — create a Yenoh Tarot account.
// Body: { email, password, display_name, zodiac_sign?, remember_me? }
// 201 { user } + session cookie. 400 bad input, 409 email taken, 429 too many tries.
// remember_me works the same as login: true = 30-day persistent cookie,
// false or absent = browser-session cookie + 12-hour server-side expiry.
// The sign-up form ticks the box by default, so a new account is remembered
// unless the visitor unticks it.
import {
  json,
  err,
  readJson,
  getClientIp,
  validEmail,
  SIGNS,
  ensureSchema,
  checkRateLimit,
  hashPassword,
  createSession,
  sessionCookie,
} from '../_lib/auth.js';

export async function onRequestPost({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);

    const rl = await checkRateLimit(db, `signup:${getClientIp(request)}`, 20, 10 * 60 * 1000);
    if (!rl.allowed) {
      return err('Too many sign-ups from this address. Try again in a few minutes.', 429);
    }

    const body = await readJson(request);
    const email = String(body.email || '').trim().toLowerCase();
    const password = body.password || '';
    const displayName = String(body.display_name || '').trim();
    const sign = body.zodiac_sign || null;
    const remember = body.remember_me === true;

    if (!validEmail(email)) return err('Enter a valid email address.', 400);
    if (typeof password !== 'string' || password.length < 8) {
      return err('Your password needs at least 8 characters.', 400);
    }
    if (!displayName || displayName.length > 50) {
      return err('Tell us your name (up to 50 characters).', 400);
    }
    if (sign !== null && !SIGNS.includes(sign)) {
      return err('Pick a real zodiac sign.', 400);
    }

    const existing = await db
      .prepare('SELECT id FROM users WHERE email = ?')
      .bind(email)
      .first();
    if (existing) {
      return err('An account with that email already exists. Try signing in instead.', 409);
    }

    const iterations = parseInt(env.PASSWORD_ITERATIONS || '100000', 10) || 100000;
    const { hash, salt } = await hashPassword(password, env.PEPPER || '', iterations);
    const id = crypto.randomUUID();
    const now = Date.now();
    await db
      .prepare(
        `INSERT INTO users (id, email, display_name, zodiac_sign, password_hash,
                            password_salt, password_iterations, email_verified,
                            created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .bind(id, email, displayName, sign, hash, salt, iterations, now, now)
      .run();

    const token = await createSession(db, id, remember);
    const user = {
      id,
      email,
      display_name: displayName,
      zodiac_sign: sign,
      role: 'user',
      email_verified: false,
      created_at: now,
    };
    return json({ user }, 201, { 'Set-Cookie': sessionCookie(token, request, remember ? 30 * 24 * 60 * 60 : null) });
  } catch (e) {
    if (e.message === 'Invalid JSON' || e.message === 'Body too large') {
      return err(e.message, 400);
    }
    return err('Something went wrong signing you up. Try again.', 500);
  }
}

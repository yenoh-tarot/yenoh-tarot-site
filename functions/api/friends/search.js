// GET /api/friends/search?q=<text> — find people who have a Yenoh account,
// by display name or email. Signed in only, so the member list is never
// scraped by strangers. Returns up to 10 matches (never yourself, never
// anyone's email address — you already know the email you typed).
import {
  json,
  err,
  ensureSchema,
  checkRateLimit,
  getClientIp,
  getSessionUser,
} from '../_lib/auth.js';
import { publicFriend } from '../_lib/friends.js';

export async function onRequestGet({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const session = await getSessionUser(db, request);
    if (!session) return err('Sign in first.', 401);

    const rl = await checkRateLimit(db, `friend-search:${getClientIp(request)}`, 60, 10 * 60 * 1000);
    if (!rl.allowed) return err('Too many tries. Try again in a few minutes.', 429);

    const q = (new URL(request.url).searchParams.get('q') || '').trim();
    if (q.length < 2) return err('Type at least 2 letters to search.', 400);
    if (q.length > 100) return err('That search is too long.', 400);

    const like = `%${q}%`;
    const rows = await db
      .prepare(
        `SELECT id, display_name, zodiac_sign, role FROM users
          WHERE id != ? AND (display_name LIKE ? COLLATE NOCASE OR email LIKE ? COLLATE NOCASE)
          ORDER BY display_name COLLATE NOCASE ASC LIMIT 10`,
      )
      .bind(session.user.id, like, like)
      .all();
    return json({ results: (rows.results || []).map(publicFriend) });
  } catch {
    return err('Something went wrong. Try again.', 500);
  }
}

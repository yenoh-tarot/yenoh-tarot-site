// POST /api/profile/post — write a short post on YOUR OWN profile page.
// Signed in only, and only on your own page: the post always belongs to the
// signed-in account, never to anyone else. Body: { body } (1–500 chars).
// Every post is checked for marketing first. If it reads like selling — a
// price, a buy link, that sort of thing — it is blocked, it never shows up,
// and you get a friendly notice (with a copy of what you wrote) so you know
// exactly why. No hold on your account. Everyone equal: Tiara's own account
// follows the same rule.
import {
  json,
  err,
  readJson,
  getClientIp,
  ensureSchema,
  checkRateLimit,
  getSessionUser,
} from '../_lib/auth.js';
import { createNotice } from '../_lib/profiles.js';
import { containsMarketing, marketingNotice, MARKETING_ERROR } from '../_lib/moderation.js';

export async function onRequestPost({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const session = await getSessionUser(db, request);
    if (!session) return err('Sign in first.', 401);
    const userId = session.user.id;

    const rl = await checkRateLimit(db, `profile-post:${getClientIp(request)}`, 20, 10 * 60 * 1000);
    if (!rl.allowed) return err('Too many tries. Try again in a few minutes.', 429);

    const body = await readJson(request);
    const text = String(body.body || '').trim();
    if (!text) return err('Write something first.', 400);
    if (text.length > 500) return err('Keep your post to 500 characters or less.', 400);

    if (containsMarketing(text)) {
      await createNotice(db, userId, 'marketing', 'A note about your post', marketingNotice(text));
      return err(MARKETING_ERROR, 400);
    }

    const now = Date.now();
    const id = crypto.randomUUID();
    await db
      .prepare('INSERT INTO profile_posts (id, user_id, body, created_at) VALUES (?, ?, ?, ?)')
      .bind(id, userId, text, now)
      .run();
    return json({ ok: true, post: { id, body: text, created_at: now } }, 201);
  } catch (e) {
    if (e.message === 'Invalid JSON' || e.message === 'Body too large') {
      return err(e.message, 400);
    }
    return err('Something went wrong. Try again.', 500);
  }
}

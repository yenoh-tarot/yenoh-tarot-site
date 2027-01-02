// POST /api/friends/remove — unfriend someone (or take back a pending
// request). Body: { user_id }. Signed in only. Removes the friendship in
// both directions and cancels any pending requests between the two of you.
import {
  json,
  err,
  readJson,
  getClientIp,
  ensureSchema,
  checkRateLimit,
  getSessionUser,
} from '../_lib/auth.js';
import { pair } from '../_lib/friends.js';

export async function onRequestPost({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const session = await getSessionUser(db, request);
    if (!session) return err('Sign in first.', 401);
    const me = session.user.id;

    const rl = await checkRateLimit(db, `friend-remove:${getClientIp(request)}`, 30, 10 * 60 * 1000);
    if (!rl.allowed) return err('Too many tries. Try again in a few minutes.', 429);

    const body = await readJson(request);
    const otherId = body.user_id;
    if (typeof otherId !== 'string' || !otherId) {
      return err('Pick someone to remove.', 400);
    }
    if (otherId === me) return err('That is you.', 400);

    const [a, b] = pair(me, otherId);
    await db
      .prepare('DELETE FROM friendships WHERE user_a = ? AND user_b = ?')
      .bind(a, b)
      .run();
    await db
      .prepare(
        `UPDATE friend_requests SET status = 'cancelled'
          WHERE status = 'pending'
            AND ((from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?))`,
      )
      .bind(me, otherId, otherId, me)
      .run();
    return json({ ok: true });
  } catch (e) {
    if (e.message === 'Invalid JSON' || e.message === 'Body too large') {
      return err(e.message, 400);
    }
    return err('Something went wrong. Try again.', 500);
  }
}

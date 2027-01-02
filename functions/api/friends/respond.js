// POST /api/friends/respond — answer a friend request.
// Body: { request_id, action: 'accept' | 'decline' }.
// Only the person the request was sent TO can answer it. Accepting makes
// you friends; declining just closes it. Nobody else can answer for you.
import {
  json,
  err,
  readJson,
  getClientIp,
  ensureSchema,
  checkRateLimit,
  getSessionUser,
} from '../_lib/auth.js';
import { addFriendship } from '../_lib/friends.js';

export async function onRequestPost({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const session = await getSessionUser(db, request);
    if (!session) return err('Sign in first.', 401);
    const me = session.user.id;

    const rl = await checkRateLimit(db, `friend-respond:${getClientIp(request)}`, 30, 10 * 60 * 1000);
    if (!rl.allowed) return err('Too many tries. Try again in a few minutes.', 429);

    const body = await readJson(request);
    const requestId = body.request_id;
    const action = body.action;
    if (typeof requestId !== 'string' || !requestId) {
      return err('Pick a request to answer.', 400);
    }
    if (action !== 'accept' && action !== 'decline') {
      return err('Say accept or decline.', 400);
    }

    const row = await db
      .prepare('SELECT id, from_user_id, to_user_id, status FROM friend_requests WHERE id = ?')
      .bind(requestId)
      .first();
    if (!row) return err('That request does not exist.', 404);
    if (row.to_user_id !== me) {
      return err('That request was not sent to you.', 403);
    }
    if (row.status !== 'pending') {
      return err('That request was already answered.', 409);
    }

    const now = Date.now();
    if (action === 'accept') {
      await addFriendship(db, row.from_user_id, row.to_user_id, now);
      await db
        .prepare("UPDATE friend_requests SET status = 'accepted', updated_at = ? WHERE id = ?")
        .bind(now, requestId)
        .run();
      return json({ ok: true, status: 'friends' });
    }
    await db
      .prepare("UPDATE friend_requests SET status = 'declined', updated_at = ? WHERE id = ?")
      .bind(now, requestId)
      .run();
    return json({ ok: true, status: 'declined' });
  } catch (e) {
    if (e.message === 'Invalid JSON' || e.message === 'Body too large') {
      return err(e.message, 400);
    }
    return err('Something went wrong. Try again.', 500);
  }
}

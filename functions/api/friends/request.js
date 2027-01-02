// POST /api/friends/request — ask someone to be your friend on Yenoh.
// Body: { to_user_id }. Signed in only.
// If they already asked you, the two requests become a friendship on the
// spot. If you are already friends, or a request is already waiting, it
// just says so — no duplicate requests, no request to yourself.
import {
  json,
  err,
  readJson,
  getClientIp,
  ensureSchema,
  checkRateLimit,
  getSessionUser,
} from '../_lib/auth.js';
import { areFriends, addFriendship } from '../_lib/friends.js';

export async function onRequestPost({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const session = await getSessionUser(db, request);
    if (!session) return err('Sign in first.', 401);
    const me = session.user.id;

    const rl = await checkRateLimit(db, `friend-request:${getClientIp(request)}`, 30, 10 * 60 * 1000);
    if (!rl.allowed) return err('Too many tries. Try again in a few minutes.', 429);

    const body = await readJson(request);
    const toUserId = body.to_user_id;
    if (typeof toUserId !== 'string' || !toUserId) {
      return err('Pick someone to add.', 400);
    }
    if (toUserId === me) return err('That is you.', 400);

    const target = await db
      .prepare('SELECT id FROM users WHERE id = ?')
      .bind(toUserId)
      .first();
    if (!target) return err('That person does not have an account.', 404);

    if (await areFriends(db, me, toUserId)) {
      return err('You are already friends.', 409);
    }

    const now = Date.now();
    // They asked you first? Then you are friends now — no second request.
    const reverse = await db
      .prepare(
        `SELECT id FROM friend_requests
          WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending'`,
      )
      .bind(toUserId, me)
      .first();
    if (reverse) {
      await addFriendship(db, me, toUserId, now);
      await db
        .prepare("UPDATE friend_requests SET status = 'accepted', updated_at = ? WHERE id = ?")
        .bind(now, reverse.id)
        .run();
      return json({ ok: true, status: 'friends' });
    }

    const existing = await db
      .prepare(
        `SELECT id, status FROM friend_requests
          WHERE from_user_id = ? AND to_user_id = ?`,
      )
      .bind(me, toUserId)
      .first();
    if (existing) {
      if (existing.status === 'pending') {
        return err('You already asked them — it is still waiting.', 409);
      }
      // Asked before and it was declined or cancelled: ask again, fresh.
      await db
        .prepare(
          "UPDATE friend_requests SET status = 'pending', created_at = ?, updated_at = ? WHERE id = ?",
        )
        .bind(now, now, existing.id)
        .run();
      return json({ ok: true, status: 'pending', request_id: existing.id });
    }

    const id = crypto.randomUUID();
    await db
      .prepare(
        `INSERT INTO friend_requests (id, from_user_id, to_user_id, status, created_at, updated_at)
         VALUES (?, ?, ?, 'pending', ?, ?)`,
      )
      .bind(id, me, toUserId, now, now)
      .run();
    return json({ ok: true, status: 'pending', request_id: id }, 201);
  } catch (e) {
    if (e.message === 'Invalid JSON' || e.message === 'Body too large') {
      return err(e.message, 400);
    }
    return err('Something went wrong. Try again.', 500);
  }
}

// POST /api/friends/invite-accept — accept an invite link.
// Body: { code }. Signed in only. Marks the invite claimed and leaves a
// friend request from the inviter waiting on you — you still say yes or no
// to the friendship itself, on your own page.
import {
  json,
  err,
  readJson,
  getClientIp,
  ensureSchema,
  checkRateLimit,
  getSessionUser,
  sha256Hex,
} from '../_lib/auth.js';
import { areFriends } from '../_lib/friends.js';

export async function onRequestPost({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const session = await getSessionUser(db, request);
    if (!session) return err('Sign in first.', 401);
    const me = session.user.id;

    const rl = await checkRateLimit(db, `invite-accept:${getClientIp(request)}`, 30, 10 * 60 * 1000);
    if (!rl.allowed) return err('Too many tries. Try again in a few minutes.', 429);

    const body = await readJson(request);
    const code = body.code;
    if (typeof code !== 'string' || !code) {
      return err('That invite link is missing its code.', 400);
    }
    const hash = await sha256Hex(code);
    const row = await db
      .prepare(
        'SELECT id, inviter_user_id, status, expires_at FROM invites WHERE code_hash = ?',
      )
      .bind(hash)
      .first();
    if (!row || row.status !== 'sent' || row.expires_at <= Date.now()) {
      return err("That invite link isn't valid any more.", 404);
    }
    if (row.inviter_user_id === me) return err('That is your own invite.', 400);

    if (await areFriends(db, me, row.inviter_user_id)) {
      return err('You are already friends.', 409);
    }

    const now = Date.now();
    // One row per pair (UNIQUE from/to): a declined or cancelled ask is
    // revived to pending rather than inserted again.
    const existingReq = await db
      .prepare(
        `SELECT id, status FROM friend_requests
          WHERE (from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?)`,
      )
      .bind(row.inviter_user_id, me, me, row.inviter_user_id)
      .first();
    if (existingReq) {
      if (existingReq.status !== 'pending') {
        await db
          .prepare(
            "UPDATE friend_requests SET status = 'pending', updated_at = ? WHERE id = ?",
          )
          .bind(now, existingReq.id)
          .run();
      }
    } else {
      await db
        .prepare(
          `INSERT INTO friend_requests (id, from_user_id, to_user_id, status, created_at, updated_at)
           VALUES (?, ?, ?, 'pending', ?, ?)`,
        )
        .bind(crypto.randomUUID(), row.inviter_user_id, me, now, now)
        .run();
    }
    await db
      .prepare("UPDATE invites SET status = 'claimed' WHERE id = ?")
      .bind(row.id)
      .run();
    return json({ ok: true, status: 'pending' });
  } catch (e) {
    if (e.message === 'Invalid JSON' || e.message === 'Body too large') {
      return err(e.message, 400);
    }
    return err('Something went wrong. Try again.', 500);
  }
}

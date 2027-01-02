// GET /api/friends/list — your friends, plus the friend requests waiting
// on you and the ones you sent. Signed in only, and only your own.
import { json, err, ensureSchema, getSessionUser } from '../_lib/auth.js';
import { publicFriend } from '../_lib/friends.js';

export async function onRequestGet({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const session = await getSessionUser(db, request);
    if (!session) return err('Sign in first.', 401);
    const me = session.user.id;

    const friendRows = await db
      .prepare(
        `SELECT u.id, u.display_name, u.zodiac_sign, u.role
           FROM friendships f JOIN users u
             ON u.id = CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END
          WHERE f.user_a = ? OR f.user_b = ?
          ORDER BY u.display_name COLLATE NOCASE ASC`,
      )
      .bind(me, me, me)
      .all();

    const incomingRows = await db
      .prepare(
        `SELECT r.id, r.created_at, u.id AS uid, u.display_name, u.zodiac_sign, u.role
           FROM friend_requests r JOIN users u ON u.id = r.from_user_id
          WHERE r.to_user_id = ? AND r.status = 'pending'
          ORDER BY r.created_at ASC`,
      )
      .bind(me)
      .all();

    const outgoingRows = await db
      .prepare(
        `SELECT r.id, r.created_at, u.id AS uid, u.display_name, u.zodiac_sign, u.role
           FROM friend_requests r JOIN users u ON u.id = r.to_user_id
          WHERE r.from_user_id = ? AND r.status = 'pending'
          ORDER BY r.created_at ASC`,
      )
      .bind(me)
      .all();

    return json({
      friends: (friendRows.results || []).map(publicFriend),
      incoming: (incomingRows.results || []).map((r) => ({
        request_id: r.id,
        created_at: r.created_at,
        from: publicFriend({ id: r.uid, display_name: r.display_name, zodiac_sign: r.zodiac_sign, role: r.role }),
      })),
      outgoing: (outgoingRows.results || []).map((r) => ({
        request_id: r.id,
        created_at: r.created_at,
        to: publicFriend({ id: r.uid, display_name: r.display_name, zodiac_sign: r.zodiac_sign, role: r.role }),
      })),
    });
  } catch {
    return err('Something went wrong. Try again.', 500);
  }
}

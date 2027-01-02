// GET /api/profile/notices — the friendly notes Yenoh Tarot has left for you.
// Signed in only, and only your own notices. A notice goes out when one of
// your posts or your bio is blocked for marketing: it shows a copy of what
// was caught, so you know exactly why, and says plainly that nothing is
// wrong with your account. In Phase 3, notices also arrive in messages.
import { json, err, ensureSchema, getSessionUser } from '../_lib/auth.js';

export async function onRequestGet({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const session = await getSessionUser(db, request);
    if (!session) return err('Sign in first.', 401);

    const rows = await db
      .prepare(
        'SELECT id, kind, title, body, created_at FROM notices WHERE user_id = ? ORDER BY created_at DESC LIMIT 20',
      )
      .bind(session.user.id)
      .all();
    return json({
      notices: (rows.results || []).map((r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        body: r.body,
        created_at: r.created_at,
      })),
    });
  } catch {
    return err('Something went wrong. Try again.', 500);
  }
}

// POST /api/auth/logout — sign out (deletes the session, clears the cookie).
import { json, getSessionUser, clearSessionCookie } from '../_lib/auth.js';

export async function onRequestPost({ request, env }) {
  const db = env.DB;
  if (!db) return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie(request) });
  const session = await getSessionUser(db, request).catch(() => null);
  if (session) {
    await db.prepare('DELETE FROM sessions WHERE id = ?').bind(session.sessionId).run();
  }
  return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie(request) });
}

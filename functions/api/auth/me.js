// GET /api/auth/me — who is signed in right now?
// 200 { user } or 401 { error } when there is no valid session.
import { json, err, ensureSchema, getSessionUser } from '../_lib/auth.js';

export async function onRequestGet({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const session = await getSessionUser(db, request);
    if (!session) return err('You are not signed in.', 401);
    return json({ user: session.user }, 200);
  } catch {
    return err('Something went wrong. Try again.', 500);
  }
}

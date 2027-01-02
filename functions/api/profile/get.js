// GET /api/profile/get?user_id=<id> — one user's public profile page.
// Public: anyone can view a profile (no sign-in needed). A profile only
// exists for a real account — an unknown id is a 404. Email is never shown.
// The friends list is shown only if that user chose to show it (or if the
// viewer IS that user). The birthday shows only if that user chose to share
// it (or if the viewer IS that user). Tiara's rule: only people who create
// an account can have a profile — there is no way to make a profile for
// anyone else, here or anywhere else in the API.
import {
  json,
  err,
  ensureSchema,
  getSessionUser,
  checkRateLimit,
  getClientIp,
} from '../_lib/auth.js';
import { BACKGROUNDS, ORB_COLORS, PATTERNS, getProfileRow, profileResponse } from '../_lib/profiles.js';
import { mediaUrl } from '../_lib/uploads.js';

export async function onRequestGet({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const rl = await checkRateLimit(db, `profile-get:${getClientIp(request)}`, 120, 10 * 60 * 1000);
    if (!rl.allowed) return err('Too many tries. Try again in a few minutes.', 429);

    const url = new URL(request.url);
    const userId = url.searchParams.get('user_id');
    if (!userId) return err('Pick a profile to look at.', 400);

    const user = await db
      .prepare('SELECT id, display_name, zodiac_sign, role, terms_agreed_at FROM users WHERE id = ?')
      .bind(userId)
      .first();
    if (!user) return err('That page does not exist.', 404);

    const session = await getSessionUser(db, request);
    const isOwner = !!session && session.user.id === userId;

    const profile = await getProfileRow(db, userId);
    const showFriends = profile.show_friends === 1 || isOwner;

    let friends = null;
    if (showFriends) {
      const rows = await db
        .prepare(
          `SELECT u.id, u.display_name, u.zodiac_sign, u.role, p.avatar_key
             FROM friendships f JOIN users u
               ON u.id = CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END
             LEFT JOIN profiles p ON p.user_id = u.id
            WHERE f.user_a = ? OR f.user_b = ?
            ORDER BY u.display_name COLLATE NOCASE ASC`,
        )
        .bind(userId, userId, userId)
        .all();
      friends = (rows.results || []).map((r) => ({
        id: r.id,
        display_name: r.display_name,
        zodiac_sign: r.zodiac_sign || null,
        role: r.role || 'user',
        avatar_url: r.avatar_key ? mediaUrl(r.avatar_key) : null,
      }));
    }

    const postRows = await db
      .prepare(
        'SELECT id, body, created_at FROM profile_posts WHERE user_id = ? ORDER BY created_at DESC LIMIT 20',
      )
      .bind(userId)
      .all();
    const posts = (postRows.results || []).map((r) => ({
      id: r.id,
      body: r.body,
      created_at: r.created_at,
    }));

    const profileOut = profileResponse(profile);
    if (!isOwner) {
      // Birthday is private unless its owner chose to share it.
      if (!profileOut.show_birthday) {
        profileOut.birthday = null;
        profileOut.birthday_label = null;
      }
      delete profileOut.show_birthday;
    }

    return json({
      user: {
        id: user.id,
        display_name: user.display_name,
        zodiac_sign: user.zodiac_sign || null,
        role: user.role || 'user',
      },
      profile: profileOut,
      backgrounds: BACKGROUNDS,
      orb_colors: ORB_COLORS,
      patterns: PATTERNS,
      friends,
      posts,
      is_owner: isOwner,
      // Only the owner needs to know whether they have agreed to the
      // sign-up disclosures; the edit panel shows the scroll until they do.
      ...(isOwner ? { terms_agreed: !!user.terms_agreed_at } : {}),
    });
  } catch {
    return err('Something went wrong. Try again.', 500);
  }
}

// POST /api/profile/update — edit YOUR OWN profile page.
// Signed in only, and you can only ever edit the profile that belongs to
// the account you are signed in as. There is no way to pass someone else's
// id: the endpoint ignores any user_id in the body and always updates the
// session user. That is Tiara's rule — a profile belongs to the signed-in
// account that created it.
// Body: { bio?, background?, show_friends?, birthday?, show_birthday?, orb_color?, pattern?, agreed? }.
// The bio is checked for marketing, like a post: if it reads like selling,
// it is blocked and a friendly notice is stored for you.
// birthday is YYYY-MM-DD (or null to clear it); show_birthday hides it from
// outside viewers. 'custom' background needs an uploaded picture first
// (POST /api/profile/upload). orb_color is one of ORB_COLORS (galaxy
// default) and pattern one of PATTERNS (none default) — the orb stays in
// the middle of the page no matter what; only its colour changes.
// agreed is the sign-up disclosures checkbox:
// anyone who has not agreed yet must agree here before saving.
import {
  json,
  err,
  readJson,
  getClientIp,
  ensureSchema,
  checkRateLimit,
  getSessionUser,
} from '../_lib/auth.js';
import { BACKGROUNDS, validBackground, ORB_COLORS, validOrbColor, PATTERNS, validPattern, createNotice, profileResponse } from '../_lib/profiles.js';
import { containsMarketing, marketingNotice, MARKETING_ERROR } from '../_lib/moderation.js';
import { validBirthday } from '../_lib/uploads.js';

export async function onRequestPost({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const session = await getSessionUser(db, request);
    if (!session) return err('Sign in first.', 401);
    const userId = session.user.id;

    const rl = await checkRateLimit(db, `profile-update:${getClientIp(request)}`, 30, 10 * 60 * 1000);
    if (!rl.allowed) return err('Too many tries. Try again in a few minutes.', 429);

    const body = await readJson(request);
    const hasBio = Object.prototype.hasOwnProperty.call(body, 'bio');
    const hasBackground = Object.prototype.hasOwnProperty.call(body, 'background');
    const hasShowFriends = Object.prototype.hasOwnProperty.call(body, 'show_friends');
    const hasBirthday = Object.prototype.hasOwnProperty.call(body, 'birthday');
    const hasShowBirthday = Object.prototype.hasOwnProperty.call(body, 'show_birthday');
    const hasOrbColor = Object.prototype.hasOwnProperty.call(body, 'orb_color');
    const hasPattern = Object.prototype.hasOwnProperty.call(body, 'pattern');
    const hasAgreed = Object.prototype.hasOwnProperty.call(body, 'agreed');
    if (!hasBio && !hasBackground && !hasShowFriends && !hasBirthday && !hasShowBirthday && !hasOrbColor && !hasPattern && !hasAgreed) {
      return err('Nothing to change.', 400);
    }

    // Sign-up disclosures: anyone who has not agreed yet (an account made
    // before the disclosures existed) must agree before saving a profile.
    const userRow = await db
      .prepare('SELECT terms_agreed_at FROM users WHERE id = ?')
      .bind(userId)
      .first();
    const agreedBefore = !!(userRow && userRow.terms_agreed_at);
    if (!agreedBefore && body.agreed !== true) {
      return err('Please read the little scroll and tick "I agree" to save your page.', 400);
    }

    let bio = null;
    let background = null;
    let showFriends = null;
    let birthday = null;
    let showBirthday = null;
    let orbColor = null;
    let pattern = null;
    if (hasBio) {
      bio = body.bio === null ? null : String(body.bio || '').trim();
      if (bio !== null && bio.length > 280) {
        return err('Keep your bio to 280 characters or less.', 400);
      }
      if (bio && containsMarketing(bio)) {
        await createNotice(db, userId, 'marketing', 'A note about your page', marketingNotice(bio));
        return err(MARKETING_ERROR, 400);
      }
    }
    if (hasBackground) {
      background = body.background;
      if (!validBackground(background)) {
        return err('Pick one of the deck backgrounds.', 400);
      }
      if (background === 'custom') {
        const row = await db
          .prepare('SELECT background_upload FROM profiles WHERE user_id = ?')
          .bind(userId)
          .first();
        if (!row || !row.background_upload) {
          return err('Upload a picture first, then pick "My picture".', 400);
        }
      }
    }
    if (hasShowFriends) {
      if (typeof body.show_friends !== 'boolean') {
        return err('Say whether your friends list shows or not.', 400);
      }
      showFriends = body.show_friends ? 1 : 0;
    }
    if (hasBirthday) {
      const v = validBirthday(body.birthday);
      if (!v.ok) return err(v.error, 400);
      birthday = v.value;
    }
    if (hasShowBirthday) {
      if (typeof body.show_birthday !== 'boolean') {
        return err('Say whether your birthday shows or not.', 400);
      }
      showBirthday = body.show_birthday ? 1 : 0;
    }
    if (hasOrbColor) {
      orbColor = body.orb_color;
      if (!validOrbColor(orbColor)) {
        return err('Pick one of the orb colours.', 400);
      }
    }
    if (hasPattern) {
      pattern = body.pattern;
      if (!validPattern(pattern)) {
        return err('Pick one of the patterns.', 400);
      }
    }

    const now = Date.now();
    const existing = await db
      .prepare('SELECT user_id FROM profiles WHERE user_id = ?')
      .bind(userId)
      .first();
    if (!existing) {
      await db
        .prepare(
          `INSERT INTO profiles (user_id, bio, background, show_friends, birthday, show_birthday, orb_color, pattern, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          userId,
          bio,
          background || 'default',
          showFriends === null ? 1 : showFriends,
          birthday,
          showBirthday === null ? 1 : showBirthday,
          orbColor || 'galaxy',
          pattern || 'none',
          now,
          now,
        )
        .run();
    } else {
      // Update only the fields the visitor sent; the rest stay as they were.
      const sets = [];
      const values = [];
      if (hasBio) { sets.push('bio = ?'); values.push(bio); }
      if (hasBackground) { sets.push('background = ?'); values.push(background); }
      if (hasShowFriends) { sets.push('show_friends = ?'); values.push(showFriends); }
      if (hasBirthday) { sets.push('birthday = ?'); values.push(birthday); }
      if (hasShowBirthday) { sets.push('show_birthday = ?'); values.push(showBirthday); }
      if (hasOrbColor) { sets.push('orb_color = ?'); values.push(orbColor); }
      if (hasPattern) { sets.push('pattern = ?'); values.push(pattern); }
      sets.push('updated_at = ?');
      values.push(now, userId);
      await db
        .prepare(`UPDATE profiles SET ${sets.join(', ')} WHERE user_id = ?`)
        .bind(...values)
        .run();
    }

    if (!agreedBefore && body.agreed === true) {
      await db
        .prepare('UPDATE users SET terms_agreed_at = ?, updated_at = ? WHERE id = ?')
        .bind(now, now, userId)
        .run();
    }

    const row = await db
      .prepare('SELECT bio, background, show_friends, avatar_key, background_upload, birthday, show_birthday, orb_color, pattern FROM profiles WHERE user_id = ?')
      .bind(userId)
      .first();
    return json({
      ok: true,
      profile: profileResponse({
        bio: row.bio || null,
        background: row.background || 'default',
        show_friends: row.show_friends ? 1 : 0,
        avatar_key: row.avatar_key || null,
        background_upload: row.background_upload || null,
        birthday: row.birthday || null,
        show_birthday: row.show_birthday ? 1 : 0,
        orb_color: row.orb_color || 'galaxy',
        pattern: row.pattern || 'none',
      }),
      backgrounds: BACKGROUNDS,
      orb_colors: ORB_COLORS,
      patterns: PATTERNS,
    });
  } catch (e) {
    if (e.message === 'Invalid JSON' || e.message === 'Body too large') {
      return err(e.message, 400);
    }
    return err('Something went wrong. Try again.', 500);
  }
}

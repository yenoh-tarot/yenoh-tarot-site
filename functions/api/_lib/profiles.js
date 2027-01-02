// Profile background choices: Tiara's own deck backs, so no two pages look
// the same. Six of the seven backs already live on yenohtarot.com (URLs
// verified live Jan 1, 2027); The Order's back is inlined on its deck page,
// so its image ships with the profile page at profile/assets/back-order.webp.
// The default is the starry night Tiara picked (Jan 2, 2027): black with
// purple and gold, stars shining on the page — a CSS starfield, no image.
// The meditating-woman picture is still a choice. The plants and galaxy-orb
// pictures are Yenoh-made (Jan 2, 2027) and ship with the profile page.
// 'custom' is a picture the person uploads themselves (R2, see
// _lib/uploads.js); it only shows in the picker once one has been uploaded.

import { mediaUrl, formatBirthday } from './uploads.js';

export const BACKGROUNDS = {
  'default': { label: 'Starry night', url: null, css: 'stars' },
  'meditating': { label: 'Meditating woman', url: '/assets/11daeed2cbab.webp' },
  'cosmic-kelly': { label: 'Cosmic Kelly', url: '/assets/d418b465b323.webp' },
  'jungle-juju': { label: 'Jungle Juju', url: '/assets/273185a0bc7b.webp' },
  'rainbow-daze': { label: 'Rainbow Daze', url: '/rainbow-daze-tarot/assets/back-rainbow.webp' },
  'enchanted-storybook': { label: 'Enchanted Storybook', url: '/assets/0cf62405bce1.webp' },
  'the-order': { label: 'The Order', url: '/profile/assets/back-order.webp' },
  'yenoh': { label: 'Yenoh', url: '/yenoh-tarot/assets/back.webp' },
  'jammin': { label: "Jammin'", url: '/jammin-tarot/assets/back.webp' },
  'plants': { label: 'Nice plants', url: '/profile/assets/bg-plants.webp' },
  'plants-bloom': { label: 'Plants & blooms', url: '/profile/assets/bg-plants-bloom.webp' },
  'galaxy-orb': { label: 'Galaxy orb', url: '/profile/assets/bg-orb.webp' },
  'custom': { label: 'My picture', url: null, upload: true },
};

export function validBackground(key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(BACKGROUNDS, key);
}

// Orb colours (Tiara, Jan 2, 2027): the orb stays in the middle of the page
// no matter what — it is the fixed centrepiece. People can change its
// colour instead: galaxy is the default, then deep colours, bright colours
// and comic colours, in that spirit. The page reads the colour from the
// profile row and puts it on the orb as data-orb (see profile/index.html).
export const ORB_COLORS = {
  'galaxy': { label: 'Galaxy' },
  'pink': { label: 'Plain pink' },
  'deep-pink': { label: 'Deep pink' },
  'fuchsia': { label: 'Fuchsia' },
  'gold': { label: 'Gold' },
  'violet': { label: 'Violet' },
  'teal': { label: 'Teal' },
  'rainbow': { label: 'Rainbow' },
};

export function validOrbColor(key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(ORB_COLORS, key);
}

// Patterns (Tiara, Jan 2, 2027): pattern options for the profile design —
// a light overlay across the page background. 'none' is the plain page.
export const PATTERNS = {
  'none': { label: 'No pattern' },
  'stars': { label: 'Stars' },
  'dots': { label: 'Polka dots' },
  'stripes': { label: 'Stripes' },
  'hearts': { label: 'Hearts' },
  'checker': { label: 'Checker' },
  'zigzag': { label: 'Zigzag' },
};

export function validPattern(key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(PATTERNS, key);
}

// Resolve a profile row's background to what the page actually shows.
// 'custom' only counts when a picture has been uploaded; otherwise the
// starry-night default steps in.
export function backgroundFor(row) {
  if (row.background === 'custom' && row.background_upload) {
    return { key: 'custom', url: mediaUrl(row.background_upload), css: null };
  }
  const key = validBackground(row.background) ? row.background : 'default';
  const b = BACKGROUNDS[key];
  return { key, url: b.url || null, css: b.css || null };
}

// The profile as the page sees it. Birthday is NOT filtered here — get.js
// hides it from outside viewers when show_birthday is off; update.js answers
// the owner, so the full row is fine there.
export function profileResponse(row) {
  const bg = backgroundFor(row);
  return {
    bio: row.bio || null,
    background: bg.key,
    background_url: bg.url,
    background_css: bg.css,
    orb_color: validOrbColor(row.orb_color) ? row.orb_color : 'galaxy',
    pattern: validPattern(row.pattern) ? row.pattern : 'none',
    show_friends: row.show_friends ? true : false,
    avatar_url: row.avatar_key ? mediaUrl(row.avatar_key) : null,
    birthday: row.birthday || null,
    birthday_label: row.birthday ? formatBirthday(row.birthday) : null,
    show_birthday: row.show_birthday ? true : false,
    custom_background_url: row.background_upload ? mediaUrl(row.background_upload) : null,
  };
}

// Store a notice for a user. Notices are the "friendly note" Tiara's rules
// promise: they show up on the account page (and, once Phase 3 messaging
// lands, in messages too). Used when a post or bio is blocked for marketing.
export async function createNotice(db, userId, kind, title, body) {
  const now = Date.now();
  await db
    .prepare(
      'INSERT INTO notices (id, user_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(crypto.randomUUID(), userId, kind, title, body, now)
    .run();
}

// A profile row may not exist yet (profiles are created lazily, on first
// edit). Defaults are what a brand-new page looks like.
export async function getProfileRow(db, userId) {
  const row = await db
    .prepare(
      'SELECT bio, background, show_friends, avatar_key, background_upload, birthday, show_birthday, orb_color, pattern FROM profiles WHERE user_id = ?',
    )
    .bind(userId)
    .first();
  if (!row) {
    return {
      bio: null, background: 'default', show_friends: 1,
      avatar_key: null, background_upload: null, birthday: null, show_birthday: 1,
      orb_color: 'galaxy', pattern: 'none',
    };
  }
  return {
    bio: row.bio || null,
    background: row.background || 'default',
    show_friends: row.show_friends ? 1 : 0,
    avatar_key: row.avatar_key || null,
    background_upload: row.background_upload || null,
    birthday: row.birthday || null,
    show_birthday: row.show_birthday ? 1 : 0,
    orb_color: row.orb_color || 'galaxy',
    pattern: row.pattern || 'none',
  };
}

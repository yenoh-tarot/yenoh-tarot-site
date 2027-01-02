// Uploads for profile pictures + custom backgrounds (Cloudflare R2, free tier).
// R2 is bound as env.R2 (bucket yenoh-uploads) in the Cloudflare dashboard at
// go-live; locally it is bound with `wrangler pages dev --r2 R2` (see
// test/run-tests.sh). Profile pictures and custom backgrounds are shown on
// public profile pages, so they are served back through
// /api/profile/media/<key> on this same domain — no public bucket needed,
// and the media endpoint only ever serves our own upload keys.
// No automated image moderation in v1: uploads are profile pictures and
// backgrounds only, one per person per kind, and any picture can be reported
// like anything else on a profile. Flag for Tiara if that ever needs review.

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

// Validate an uploaded file (a File/Blob from multipart form data).
// Returns { ok: true, ext } or { ok: false, error } with plain words.
export function validateImageFile(file) {
  if (!file || typeof file !== 'object' || typeof file.type !== 'string') {
    return { ok: false, error: 'Pick a picture to upload.' };
  }
  const ext = ALLOWED_IMAGE_TYPES[file.type.toLowerCase()];
  if (!ext) {
    return { ok: false, error: 'That file is not a picture. Use a JPG, PNG, WebP or GIF.' };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return { ok: false, error: 'That picture is too big — keep it under 5 MB.' };
  }
  if (file.size <= 0) return { ok: false, error: 'That file looks empty.' };
  return { ok: true, ext };
}

// One key per person per kind, so a new upload replaces the old one.
export function uploadKey(kind, userId, ext) {
  return `${kind}/${userId}/${crypto.randomUUID()}.${ext}`;
}

// A media key is only ever one of our own uploads: avatar/ or background/,
// the owner's user id, a uuid file name, and a picture extension. Anything
// else — including "../" tricks — is not a key and gets a 404.
const KEY_RE = /^(avatar|background)\/[A-Za-z0-9-]+\/[A-Za-z0-9-]+\.(jpg|jpeg|png|webp|gif)$/;
export function validMediaKey(key) {
  return typeof key === 'string' && KEY_RE.test(key);
}

export function mediaUrl(key) {
  return '/api/profile/media/' + key;
}

// Birthday: YYYY-MM-DD, a real date, not in the future. Empty clears it.
// No age gate: Tiara has not set a minimum age for accounts, and none is
// invented here — flag for her if she wants one.
export function validBirthday(value) {
  if (value === null || value === undefined || value === '') return { ok: true, value: null };
  if (typeof value !== 'string') {
    return { ok: false, error: 'That birthday does not look right.' };
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return { ok: false, error: 'Use a date like 1994-04-16 for your birthday.' };
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) {
    return { ok: false, error: 'That birthday is not a real date.' };
  }
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  if (Date.UTC(+m[1], +m[2] - 1, +m[3]) > todayUtc) {
    return { ok: false, error: 'Your birthday cannot be in the future.' };
  }
  return { ok: true, value };
}

// "1994-04-16" -> "April 16, 1994". Built from parts, never from a Date
// object, so no timezone can shift the day.
export function formatBirthday(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!m) return null;
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  return `${months[+m[2] - 1]} ${+m[3]}, ${m[1]}`;
}

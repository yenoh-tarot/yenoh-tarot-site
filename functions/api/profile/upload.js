// POST /api/profile/upload — upload a profile picture or a custom background.
// Signed in only, and only ever for the account you are signed in as (the
// endpoint never takes a user id). multipart/form-data:
//   kind=avatar|background, file=<image> (JPG, PNG, WebP or GIF, under 5 MB).
// Files go to Cloudflare R2 (bucket yenoh-uploads, bound as env.R2) — free
// tier, 10 GB. The old picture for that kind is deleted, so one person keeps
// at most one avatar and one custom background in the bucket. Uploading a
// background also makes it the page's background right away.
// 200 { ok, kind, url, key }. 503 if R2 is not bound yet.
import {
  json,
  err,
  ensureSchema,
  getSessionUser,
  checkRateLimit,
  getClientIp,
} from '../_lib/auth.js';
import { getProfileRow } from '../_lib/profiles.js';
import { validateImageFile, uploadKey, mediaUrl } from '../_lib/uploads.js';

export async function onRequestPost({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  if (!env.R2) return err('Picture uploads are not set up yet.', 503);
  try {
    await ensureSchema(db);
    const session = await getSessionUser(db, request);
    if (!session) return err('Sign in first.', 401);
    const userId = session.user.id;

    const rl = await checkRateLimit(db, `profile-upload:${getClientIp(request)}`, 10, 10 * 60 * 1000);
    if (!rl.allowed) return err('Too many tries. Try again in a few minutes.', 429);

    let form;
    try {
      form = await request.formData();
    } catch {
      return err('That upload did not come through.', 400);
    }
    const kind = form.get('kind');
    if (kind !== 'avatar' && kind !== 'background') {
      return err('Say whether this is your picture or your background.', 400);
    }
    const file = form.get('file');
    const v = validateImageFile(file);
    if (!v.ok) return err(v.error, 400);

    const key = uploadKey(kind, userId, v.ext);
    await env.R2.put(key, file, { httpMetadata: { contentType: file.type } });

    // Replace the old one (best effort — the new picture is already saved).
    const row = await getProfileRow(db, userId);
    const oldKey = kind === 'avatar' ? row.avatar_key : row.background_upload;
    if (oldKey && oldKey !== key) {
      try {
        await env.R2.delete(oldKey);
      } catch {}
    }

    const now = Date.now();
    const existing = await db
      .prepare('SELECT user_id FROM profiles WHERE user_id = ?')
      .bind(userId)
      .first();
    if (!existing) {
      await db
        .prepare(
          `INSERT INTO profiles (user_id, bio, background, show_friends, avatar_key, background_upload, created_at, updated_at)
           VALUES (?, NULL, ?, 1, ?, ?, ?, ?)`,
        )
        .bind(
          userId,
          kind === 'background' ? 'custom' : 'default',
          kind === 'avatar' ? key : null,
          kind === 'background' ? key : null,
          now,
          now,
        )
        .run();
    } else if (kind === 'avatar') {
      await db
        .prepare('UPDATE profiles SET avatar_key = ?, updated_at = ? WHERE user_id = ?')
        .bind(key, now, userId)
        .run();
    } else {
      await db
        .prepare("UPDATE profiles SET background_upload = ?, background = 'custom', updated_at = ? WHERE user_id = ?")
        .bind(key, now, userId)
        .run();
    }

    return json({ ok: true, kind, url: mediaUrl(key), key });
  } catch {
    return err('Something went wrong. Try again.', 500);
  }
}

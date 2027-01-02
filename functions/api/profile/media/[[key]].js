// GET /api/profile/media/<key> — serve a profile picture or custom
// background out of R2. The key is only ever one of our own uploads
// (avatar/ or background/ + user id + uuid + picture extension), so nothing
// else in the bucket can be reached through here. Profile pictures and
// backgrounds are shown on public profile pages, so this is public — no
// sign-in needed. 404 for any key that is not one of ours, or not in R2.
// 503 if R2 is not bound yet.
import { validMediaKey } from '../../_lib/uploads.js';

export async function onRequestGet({ env, params }) {
  if (!env.R2) return new Response('Uploads are not set up yet.', { status: 503 });
  let key = params.key;
  if (Array.isArray(key)) key = key.join('/');
  if (!validMediaKey(key)) {
    return new Response('That picture does not exist.', { status: 404 });
  }
  const obj = await env.R2.get(key);
  if (!obj) return new Response('That picture does not exist.', { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('Cache-Control', 'public, max-age=86400');
  return new Response(obj.body, { headers });
}

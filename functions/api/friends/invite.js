// Friend invites by email — the easy contacts version.
// POST /api/friends/invite — invite someone who does not have a Yenoh
// account yet. Body: { email }. Signed in only. The invite is recorded and
// an email goes out with a link to the account page; the link carries a
// one-time code. If the person already has an account, no invite is made —
// instead a friend request is sent to them, and the page says so.
// GET /api/friends/invite?code=<code> — look an invite link up: who sent it.
// No sign-in needed; the code itself is the secret. Used by the account page
// banner ("You were invited by …").
import {
  json,
  err,
  readJson,
  getClientIp,
  validEmail,
  ensureSchema,
  checkRateLimit,
  getSessionUser,
  sha256Hex,
} from '../_lib/auth.js';
import { sendEmail } from '../_lib/email.js';
import { areFriends } from '../_lib/friends.js';

const INVITE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function inviteCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function findInvite(db, code) {
  const hash = await sha256Hex(code);
  const row = await db
    .prepare(
      `SELECT i.id, i.inviter_user_id, i.invitee_email, i.status, i.expires_at,
              u.display_name, u.zodiac_sign
         FROM invites i JOIN users u ON u.id = i.inviter_user_id
        WHERE i.code_hash = ?`,
    )
    .bind(hash)
    .first();
  if (!row || row.status !== 'sent' || row.expires_at <= Date.now()) return null;
  return row;
}

export async function onRequestPost({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const session = await getSessionUser(db, request);
    if (!session) return err('Sign in first.', 401);
    const me = session.user.id;

    const rl = await checkRateLimit(db, `invite:${me}`, 10, 60 * 60 * 1000);
    if (!rl.allowed) return err('Too many invites. Try again in a little while.', 429);

    const body = await readJson(request);
    const email = String(body.email || '').trim().toLowerCase();
    if (!validEmail(email)) return err('Enter a valid email address.', 400);
    if (email === session.user.email) return err('That is your own email.', 400);

    // They already have an account: no invite — send a friend request instead.
    const existing = await db
      .prepare('SELECT id FROM users WHERE email = ?')
      .bind(email)
      .first();
    if (existing) {
      if (await areFriends(db, me, existing.id)) {
        return err('You are already friends.', 409);
      }
      const now = Date.now();
      // One row per pair (UNIQUE from/to): a declined or cancelled ask is
      // revived to pending rather than inserted again.
      const existingReq = await db
        .prepare(
          `SELECT id, status FROM friend_requests
            WHERE (from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?)`,
        )
        .bind(me, existing.id, existing.id, me)
        .first();
      if (existingReq) {
        if (existingReq.status !== 'pending') {
          await db
            .prepare(
              "UPDATE friend_requests SET status = 'pending', updated_at = ? WHERE id = ?",
            )
            .bind(now, existingReq.id)
            .run();
        }
      } else {
        await db
          .prepare(
            `INSERT INTO friend_requests (id, from_user_id, to_user_id, status, created_at, updated_at)
             VALUES (?, ?, ?, 'pending', ?, ?)`,
          )
          .bind(crypto.randomUUID(), me, existing.id, now, now)
          .run();
      }
      return json({ ok: true, already_member: true });
    }

    // Already invited and still waiting? Just resend the same link.
    const now = Date.now();
    const prior = await db
      .prepare(
        `SELECT id FROM invites WHERE inviter_user_id = ? AND invitee_email = ?
          AND status = 'sent' AND expires_at > ?`,
      )
      .bind(me, email, now)
      .first();
    if (prior) {
      return json({ ok: true, already_invited: true });
    }

    const code = inviteCode();
    const hash = await sha256Hex(code);
    await db
      .prepare(
        `INSERT INTO invites (id, inviter_user_id, invitee_email, code_hash, status, created_at, expires_at)
         VALUES (?, ?, ?, ?, 'sent', ?, ?)`,
      )
      .bind(crypto.randomUUID(), me, email, hash, now, now + INVITE_TTL_MS)
      .run();

    const link = `https://yenohtarot.com/account/?invite=${code}`;
    await sendEmail(env, {
      to: email,
      subject: `${session.user.display_name} invited you to Yenoh Tarot`,
      text:
        `Hi — ${session.user.display_name} invited you to join them on Yenoh Tarot, ` +
        `where you can save your sign, find your friends, and keep your readings yours.\n\n` +
        `Make your account here: ${link}\n\n` +
        `If you were not expecting this, just ignore it. — Yenoh Tarot`,
    });
    return json({ ok: true, invite_link: link }, 201);
  } catch (e) {
    if (e.message === 'Invalid JSON' || e.message === 'Body too large') {
      return err(e.message, 400);
    }
    return err('Something went wrong. Try again.', 500);
  }
}

export async function onRequestGet({ request, env }) {
  const db = env.DB;
  if (!db) return err('Accounts are not set up yet (no database bound).', 503);
  try {
    await ensureSchema(db);
    const code = new URL(request.url).searchParams.get('code') || '';
    if (!code) return err('That invite link is missing its code.', 400);
    const row = await findInvite(db, code);
    if (!row) return err("That invite link isn't valid any more.", 404);
    return json({
      inviter: {
        id: row.inviter_user_id,
        display_name: row.display_name,
        zodiac_sign: row.zodiac_sign || null,
      },
    });
  } catch {
    return err('Something went wrong. Try again.', 500);
  }
}

// Shared helpers for the Yenoh Tarot account API (Cloudflare Pages Functions).
// Runs on the Workers runtime: WebCrypto only, no Node APIs.
// No secrets live in this file. The password pepper is an env secret (PEPPER).

export const SESSION_COOKIE = 'yenoh_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const SESSION_TTL_SHORT_MS = 12 * 60 * 60 * 1000; // 12 hours

const enc = new TextEncoder();

export const SIGNS = [
  'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo',
  'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces',
];

// ---------------------------------------------------------------- responses
export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function err(message, status = 400) {
  return json({ error: message }, status);
}

export async function readJson(request, maxBytes = 10240) {
  const text = await request.text();
  if (text.length > maxBytes) throw new Error('Body too large');
  try {
    return JSON.parse(text || '{}');
  } catch {
    throw new Error('Invalid JSON');
  }
}

export function getClientIp(request) {
  return request.headers.get('CF-Connecting-IP') || 'unknown';
}

// ---------------------------------------------------------------- validation
export function validEmail(email) {
  return (
    typeof email === 'string' &&
    email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())
  );
}

export function publicUser(row) {
  return {
    id: row.id,
    email: row.email,
    display_name: row.display_name,
    zodiac_sign: row.zodiac_sign || null,
    role: row.role || 'user',
    email_verified: !!row.email_verified,
    created_at: row.created_at,
  };
}

// ---------------------------------------------------------------- base64
function b64encode(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function b64urlencode(buf) {
  return b64encode(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64decode(str) {
  const bin = atob(str);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------- passwords
// PBKDF2-SHA256 with a per-user salt and a server-side pepper (env secret).
// Iteration count is env PASSWORD_ITERATIONS (default 100000). On Workers Free
// the CPU budget is 10 ms/request; PBKDF2 is native WebCrypto so 100k fits,
// but if sign-ups ever fail with CPU errors, lower it or move to Workers Paid.
function peppered(password, pepper) {
  return pepper ? `${password}\u0000${pepper}` : password;
}

export async function hashPassword(password, pepper, iterations) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(peppered(password, pepper)), 'PBKDF2', false, ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256,
  );
  return { hash: b64encode(bits), salt: b64encode(salt), iterations };
}

export async function verifyPassword(password, pepper, saltB64, hashB64, iterations) {
  const salt = b64decode(saltB64);
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(peppered(password, pepper)), 'PBKDF2', false, ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256,
  );
  const expected = b64decode(hashB64);
  const actual = new Uint8Array(bits);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

// ---------------------------------------------------------------- schema
// Idempotent: safe to run on every request. Keeps deploy simple — no separate
// migration step is needed for phase 1 (migrations/0001_init.sql is the
// canonical copy of the same schema, for review).
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  zodiac_sign TEXT,
  role TEXT NOT NULL DEFAULT 'user',
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_iterations INTEGER NOT NULL DEFAULT 100000,
  email_verified INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL
);`;

export async function ensureSchema(db) {
  // D1's exec() does not reliably run multi-statement SQL, so each statement
  // goes through as its own prepared statement in one batch round-trip.
  const statements = SCHEMA.split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  await db.batch(statements.map((sql) => db.prepare(sql)));
}

// ---------------------------------------------------------------- rate limit
export async function checkRateLimit(db, key, maxAttempts, windowMs) {
  const now = Date.now();
  const row = await db
    .prepare('SELECT attempts, window_start FROM rate_limits WHERE key = ?')
    .bind(key)
    .first();
  if (!row || now - row.window_start > windowMs) {
    await db
      .prepare('INSERT OR REPLACE INTO rate_limits (key, attempts, window_start) VALUES (?, 1, ?)')
      .bind(key, now)
      .run();
    return { allowed: true, remaining: maxAttempts - 1 };
  }
  if (row.attempts >= maxAttempts) return { allowed: false, remaining: 0 };
  await db
    .prepare('UPDATE rate_limits SET attempts = attempts + 1 WHERE key = ?')
    .bind(key)
    .run();
  return { allowed: true, remaining: maxAttempts - row.attempts - 1 };
}

// ---------------------------------------------------------------- sessions
// The raw token goes to the visitor's cookie; only its SHA-256 hash is stored.
// Remembered sessions last 30 days. A session created without "Remember me"
// lasts 12 hours server-side and rides on a browser-session cookie (no
// Max-Age), so it ends when the visitor closes the browser.
export async function createSession(db, userId, remember = true) {
  const token = b64urlencode(crypto.getRandomValues(new Uint8Array(32)));
  const id = await sha256Hex(token);
  const now = Date.now();
  const ttl = remember ? SESSION_TTL_MS : SESSION_TTL_SHORT_MS;
  await db
    .prepare(
      'INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(id, userId, now, now + ttl, now)
    .run();
  return token;
}

// maxAgeSeconds null = browser-session cookie (no Max-Age): the browser
// drops it when it closes. Otherwise a persistent cookie for that many
// seconds (30 days = 2592000).
export function sessionCookie(token, request, maxAgeSeconds = 30 * 24 * 60 * 60) {
  const secure = new URL(request.url).protocol === 'https:';
  let cookie =
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; ` +
    `${secure ? 'Secure; ' : ''}SameSite=Lax; Path=/`;
  if (maxAgeSeconds != null) cookie += `; Max-Age=${maxAgeSeconds}`;
  return cookie;
}

export function clearSessionCookie(request) {
  const secure = new URL(request.url).protocol === 'https:';
  return (
    `${SESSION_COOKIE}=; HttpOnly; ` +
    `${secure ? 'Secure; ' : ''}SameSite=Lax; Path=/; Max-Age=0`
  );
}

export async function getSessionUser(db, request) {
  const cookie = request.headers.get('Cookie') || '';
  const m = cookie.match(/(?:^|;\s*)yenoh_session=([^;]+)/);
  if (!m) return null;
  let token;
  try {
    token = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  const id = await sha256Hex(token);
  const row = await db
    .prepare(
      `SELECT s.id AS sid, u.id AS uid, u.email, u.display_name, u.zodiac_sign,
              u.role, u.email_verified, u.created_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.id = ? AND s.expires_at > ?`,
    )
    .bind(id, Date.now())
    .first();
  if (!row) return null;
  return {
    sessionId: row.sid,
    user: {
      id: row.uid,
      email: row.email,
      display_name: row.display_name,
      zodiac_sign: row.zodiac_sign || null,
      role: row.role || 'user',
      email_verified: !!row.email_verified,
      created_at: row.created_at,
    },
  };
}

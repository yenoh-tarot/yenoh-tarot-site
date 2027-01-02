// Password-reset code helpers.
// Codes are 6 digits, single-use, short-lived, and stored hashed (SHA-256)
// server-side — the same way session tokens are stored. A code dies after
// 5 wrong tries.
import { sha256Hex } from './auth.js';

export const RESET_CODE_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const RESET_CODE_MAX_ATTEMPTS = 5;

export function makeResetCode() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000;
  return String(n);
}

export async function hashResetCode(code) {
  return sha256Hex(code);
}

// Pure check, unit-tested in test/reset-unit.mjs: a row is usable only while
// it is unused, under the attempt limit, and inside its expiry.
export function codeUsable(row, now) {
  if (!row) return false;
  if (row.used) return false;
  if (row.attempts >= RESET_CODE_MAX_ATTEMPTS) return false;
  if (row.expires_at <= now) return false;
  return true;
}

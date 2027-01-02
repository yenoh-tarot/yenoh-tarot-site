-- Yenoh Tarot accounts — profile features (Jan 2, 2027).
-- Profile picture, custom background uploads, birthday + hide toggle,
-- and the sign-up disclosures agreement.
-- Apply on top of migrations/0002_phase2.sql. The same statements live in
-- ensureSchema() in functions/api/_lib/auth.js, which runs them on every
-- auth request (idempotent), so this file is the canonical copy for review
-- and for running once by hand if ever needed.

ALTER TABLE profiles ADD COLUMN avatar_key TEXT;
ALTER TABLE profiles ADD COLUMN background_upload TEXT;
ALTER TABLE profiles ADD COLUMN birthday TEXT;
ALTER TABLE profiles ADD COLUMN show_birthday INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN terms_agreed_at INTEGER;

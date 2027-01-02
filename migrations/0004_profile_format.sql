-- Profile format options (Tiara, Jan 2, 2027): the orb stays in the middle
-- of the page no matter what — it is the fixed centrepiece. People can
-- change the orb's colour (galaxy default, then pink, deep pink, fuchsia,
-- gold, violet, teal, rainbow) and pick a pattern overlay for the page
-- design (none default). The live D1 gets the same columns automatically
-- from ensureSchema on the first Phase 2 request — this file is the record,
-- not a separate step.
ALTER TABLE profiles ADD COLUMN orb_color TEXT NOT NULL DEFAULT 'galaxy';
ALTER TABLE profiles ADD COLUMN pattern TEXT NOT NULL DEFAULT 'none';

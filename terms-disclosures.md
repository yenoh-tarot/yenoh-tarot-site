# Sign-up disclosures — canonical wording

The little scroll every new account sees before they can join. It lives in
the sign-up / profile-creation flow ONLY — it is not a site-wide terms page.
It shows in three places, with the same words in each (the pages are static,
so the text is copied by hand — if this wording changes, change all three):

1. `account/index.html` — the account-page sign-up form
2. `homepage-popup.html` — the homepage pop-up sign-up form
3. `profile/index.html` — the profile edit panel, only for people who have
   not agreed yet (accounts made before the disclosures existed)

The checkbox under it is required to continue. The moment someone agrees is
stored in `users.terms_agreed_at` (set by `functions/api/auth/signup.js`,
or by `functions/api/profile/update.js` for older accounts).

---

## A few things before you join

**Your page is yours.** Your profile shows your name, your sign, and your
birthday if you choose to share it. You can hide your birthday any time,
and you can hide your friends list too. Only people who make an account
get a profile, and nobody can make or change a profile for someone else.

**No marketing or selling — not yet.** Right now, profiles and messages
are for connecting, not for promoting or selling. That means no prices,
no "buy this," no shop links. Any marketing done or attempted before it
is allowed will be blocked until changes are made to allow it. If
something of yours is blocked, you will get a friendly note showing you
what was caught — nothing happens to your account, no hold, no trouble.

**Everyone is equal.** These rules apply to everyone — including Tiara's
own account.

**Your information stays safe.** We only ask for your name, your email,
and your sign if you want to share it. Your password is stored scrambled,
never in plain words. We never read your address book. You can report
anything that feels wrong, and Tiara only ever sees a message if someone
reports it.

**Be kind.**

// Outgoing email for the Yenoh Tarot account API.
// $0 on the free tier: Resend (100 emails/day free). The API key lives in the
// Cloudflare dashboard as the RESEND_API_KEY secret — never in the repo.
// Sending from tiara@yenohtarot.com needs the yenohtarot.com domain verified
// in Resend first (a few DNS records, $0) — a go-live step, see README.md.
//
// Local dev / tests: with no RESEND_API_KEY set, nothing is sent anywhere.
// The caller gets { sent: false, dev: true } and can log what would have
// been sent. That keeps tests offline and keeps codes out of production logs.

const RESEND_URL = 'https://api.resend.com/emails';

export async function sendEmail(env, { to, subject, text, html }) {
  const key = env.RESEND_API_KEY || '';
  if (key) {
    try {
      const res = await fetch(RESEND_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: 'Yenoh Tarot <tiara@yenohtarot.com>',
          to: [to],
          subject,
          text,
          html: html || undefined,
        }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.error('Resend send failed:', res.status, errText.slice(0, 200));
        return { sent: false, error: `email provider error (${res.status})` };
      }
      return { sent: true };
    } catch (e) {
      console.error('Resend send failed:', e.message);
      return { sent: false, error: 'email provider error' };
    }
  }
  // No sender configured (local dev / tests): send nothing.
  console.log(`[dev email] to=${to} subject=${subject}`);
  return { sent: false, dev: true };
}

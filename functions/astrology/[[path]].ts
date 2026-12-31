// Pages Function for /astrology/* — serves Tiara's Astrology page on yenohtarot.com.
// Every request under /astrology/ is delegated to the Hatch-built astrology
// worker (../../astro-worker.js), which serves the client files from the Pages
// ASSETS binding and runs the server actions (daily horoscopes, birth charts,
// my-sign) against the D1 database bound as DB.
//
// Two translations happen here, because the worker was built to run at a site
// root while the page lives under /astrology/:
// 1. The browser client posts actions to ./actions relative to the page, i.e.
//    /astrology/actions, but the worker only answers POST /actions — so the
//    action path is rewritten to /actions before delegating. GETs keep their
//    real path so ASSETS can find the client files.
// 2. The worker requires the public-access header for guest (signed-out)
//    calls, and the browser client never sends it, so this function injects it
//    from the SPACE_SHORTCODE env var. The page is public — no sign-in
//    anywhere — which is exactly what the header means here.
//
// Only /astrology/* routes through this function; the rest of the site stays
// plain static Pages hosting.
import astroWorker from "../../astro-worker.js";

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  let req = request;
  if (url.pathname === "/astrology/actions" || url.pathname === "/astrology/__hatch/read-only-actions") {
    url.pathname = url.pathname.slice("/astrology".length);
    req = new Request(url.toString(), request);
  }
  const headers = new Headers(req.headers);
  if (env.SPACE_SHORTCODE) {
    headers.set("x-cloudflare-spaces-public-access", env.SPACE_SHORTCODE);
  }
  req = new Request(req, { headers });
  const execution = { waitUntil: (p) => context.waitUntil(p) };
  return astroWorker.fetch(req, env, execution);
}

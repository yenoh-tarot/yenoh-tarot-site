// Marketing / selling detection for profile posts and bios.
// In Phase 3 the same check runs on messages.
// Tiara's rule (Jan 1, 2027): no prices, no "buy this", no shop links on
// profile pages or in messages — not yet. When something is caught, the
// post/message is blocked (not delivered) and the person gets a friendly
// notice showing what was caught. No hold on their account. Everyone equal:
// Tiara's own account follows the same rules as everyone else.

// Price patterns: $20, £15, €10, "20 dollars", "only $5".
const PRICE_RE = /[$£€]\s*\d|\b\d+\s*(dollars?|usd|bucks)\b|\bonly\s*[$£€]?\s*\d/i;
// Selling words: price, sale, discount, "for sale", "buy this/now", "shop link",
// "order now", "DM to buy", "link in bio", "free shipping", discount codes.
const SELL_RE = /\b(price|pricing|for sale|selling|on sale|discount|% off|free shipping|limited time|promo code|coupon|use code|buy (this|now|it|one)|order now|shop (now|here|link|my)|dm (me )?(to )?(buy|order)|link in bio|add to cart|checkout)\b/i;
// Shop links: a URL that looks like a shop (store, buy, cart, checkout,
// Etsy, Shopify, Amazon, eBay).
const SHOP_LINK_RE = /https?:\/\/\S*(shop|store|buy|cart|checkout|etsy|shopify|amazon|ebay)/i;

export function containsMarketing(text) {
  if (typeof text !== 'string' || !text.trim()) return false;
  return PRICE_RE.test(text) || SELL_RE.test(text) || SHOP_LINK_RE.test(text);
}

// The friendly notice that goes out when something is caught. It shows a
// copy of the blocked text, so the person knows exactly why. Wording follows
// Tiara's approved community-rules draft: "It's in the works and will be
// available soon. Just not right now." / "Nothing happens to your account.
// No hold, no punishment. Just 'not yet.'"
export function marketingNotice(blockedText) {
  return (
    `Hi love — this one didn't go through. Yenoh Tarot doesn't allow ` +
    `marketing or selling on the site right now — no prices, no "buy this", ` +
    `no shop links. It's in the works and it'll be here soon, just not right ` +
    `now. Nothing's wrong with your account — no hold, no trouble at all, ` +
    `promise. Here's what got caught, so you can see exactly why:\n\n"${blockedText}"`
  );
}

// The short error the page shows when a post or bio is blocked.
export const MARKETING_ERROR =
  `That looks like marketing or selling — a price, a buy link, that sort of ` +
  `thing — and Yenoh Tarot doesn't allow that on pages right now. It's in the ` +
  `works. Nothing's wrong with your account; it just didn't go through.`;

import type { BrowserContext } from "@playwright/test";

/**
 * Cloudflare's widget as its published test site keys behave, the one dummy token minted after each render and reset
 * returns, which the real server half passes under the published test secret.
 */
const STAND_IN = `
const widgets = new Map();
const mint = (id) => setTimeout(() => widgets.get(id)?.callback("XXXX.DUMMY.TOKEN.XXXX"));
window.turnstile = {
  render(container, options) {
    const id = crypto.randomUUID();
    widgets.set(id, options);
    mint(id);
    return id;
  },
  reset: mint,
  remove: (id) => widgets.delete(id),
};
`;

/**
 * Every request `context` sends to Cloudflare's address, whatever its path, so a script address moved in the
 * application cannot return a journey to the network. Each context needs its own: a route is one context's alone.
 */
export async function standInForTurnstile(context: BrowserContext): Promise<void> {
  await context.route("https://challenges.cloudflare.com/**", (route) => route.fulfill({ contentType: "text/javascript", body: STAND_IN }));
}

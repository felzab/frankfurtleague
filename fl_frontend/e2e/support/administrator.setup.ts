import { ADMINISTRATOR_STATE, test } from "./journey";
import { PEOPLE } from "./madeUpLeague";
import { enrolPasskey, signInWithCode } from "./signIn";

/** The administrator these journeys sign in as, and no other journey. */
const ADMINISTRATOR = PEOPLE.administrators.setup;

// Set up on desktop's Chromium, since the Verwaltung takes a passkey session alone and WebKit holds no authenticator;
// the session is bound to no browser, so the phone's WebKit reads the same pages under it.
test("the administration's session", async ({ page, context }) => {
  await signInWithCode(page, ADMINISTRATOR);
  await enrolPasskey(page, context);

  await context.storageState({ path: ADMINISTRATOR_STATE });
});

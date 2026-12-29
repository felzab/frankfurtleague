import { describe, expect, it } from "vitest";

import { GRANT_WAIT } from "../grant";
import { SERVER_COPY } from "../serverCopy";
import { renderMail } from "./emailShell";
import { mailFor } from "./mailKinds";

const LINK = { token: "example-one", secret: null, origin: "http://localhost:3000" };

const text = (mail: ReturnType<typeof mailFor>) => renderMail(mail).text;

describe("a holder's own change", () => {
  /* Its reader decides by the wait. */
  it.each(["administration", "owner"] as const)("states the %s's wait to either address", (holder) => {
    const wait = SERVER_COPY.mail.addressChange.holderWait(GRANT_WAIT);

    expect(text(mailFor("address_change_link", { kind: "address_change_link", way: "account", holder }, LINK))).toContain(wait);
    expect(text(mailFor("address_change_notice", { kind: "address_change_notice", way: "account", holder }, LINK))).toContain(wait);
  });
});

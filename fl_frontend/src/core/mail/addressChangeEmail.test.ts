import { describe, expect, it } from "vitest";

import { HOLDER_WAIT } from "../addressChange";
import { SERVER_COPY } from "../serverCopy";
import { renderMail } from "./emailShell";
import { mailFor } from "./mailKinds";

const LINK = { token: "example-one", secret: null, origin: "http://localhost:3000", to: "kontakt@schule.example.org" };

const text = (mail: ReturnType<typeof mailFor>) => renderMail(mail).text;

describe("a holder's own change", () => {
  /* Its reader decides by the wait, which a row a handover names serves as the owner's. */
  it.each(["administration", "owner"] as const)("states the %s's wait to either address", (holder) => {
    const wait = SERVER_COPY.mail.addressChange.holderWait(HOLDER_WAIT[holder]);

    expect(text(mailFor("address_change_link", { kind: "address_change_link", way: "account", holder }, LINK))).toContain(wait);
    expect(text(mailFor("address_change_notice", { kind: "address_change_notice", way: "account", holder }, LINK))).toContain(wait);
  });
});

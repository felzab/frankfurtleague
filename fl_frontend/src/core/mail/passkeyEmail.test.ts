import { describe, expect, it } from "vitest";

import { SERVER_COPY } from "../serverCopy";
import { mailFor } from "./mailKinds";

describe("a passkey notice", () => {
  /* One builder words both kinds: a removal worded as a set-up tells the holder of a hijacked account nothing to stop. */
  it("names a removal as a removal", () => {
    const mail = mailFor(
      "passkey_erased",
      { kind: "passkey_erased", instant: "2026-10-17T10:00:00Z" },
      { token: null, secret: null, origin: "http://localhost:3000", to: "kontakt@schule.example.org" },
    );

    expect(mail.subjectLine).toBe(SERVER_COPY.mail.passkeyRemoved.subject);
  });
});

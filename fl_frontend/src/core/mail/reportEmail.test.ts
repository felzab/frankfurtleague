import { describe, expect, it } from "vitest";

import { KONTAKT_EMAIL } from "../brand";
import { SERVER_COPY } from "../serverCopy";
import { renderMail } from "./emailShell";
import { mailFor } from "./mailKinds";

describe("a report's mails", () => {
  // The harm: anyone may type any address into the report, so a stranger's first mail from the league lacks the Art. 21
  // line and the way to have the address deleted.
  it("carry the Art. 21 line and its „Nicht du?“ on the receipt", () => {
    const [objection] = SERVER_COPY.mail.objection(KONTAKT_EMAIL);
    const receipt = renderMail(
      mailFor(
        "report",
        { kind: "report", stage: "received" },
        { token: null, secret: null, origin: "http://localhost:3000", to: "melder@example.org" },
      ),
    ).text;

    expect(receipt).toContain(objection);
    expect(receipt).toContain(SERVER_COPY.mail.notYou.firstContact);
  });
});

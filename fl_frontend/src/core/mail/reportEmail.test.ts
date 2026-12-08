import { describe, expect, it } from "vitest";

import { KONTAKT_EMAIL } from "../brand";
import { SERVER_COPY } from "../serverCopy";
import { renderMail } from "./emailShell";
import { mailFor } from "./mailKinds";

import type { FLReportData } from "../generated/client/types";

const rendered = (stage: FLReportData["stage"]) =>
  renderMail(
    mailFor("report", { kind: "report", stage }, { token: null, secret: null, origin: "http://localhost:3000", to: "melder@example.org" }),
  ).text;

describe("a report's mails", () => {
  // The harm: anyone may type any address into the report, so a stranger's first mail from the league lacks the Art. 21
  // line and the way to have the address deleted.
  it("carry the Art. 21 line and its „Nicht du?“ on the receipt alone", () => {
    const [objection] = SERVER_COPY.mail.objection(KONTAKT_EMAIL);
    const notYou = SERVER_COPY.mail.notYou.firstContact;

    expect(rendered("received")).toContain(objection);
    expect(rendered("received")).toContain(notYou);
    expect(rendered("removed")).not.toContain(objection);
    expect(rendered("removed")).not.toContain(notYou);
  });
});

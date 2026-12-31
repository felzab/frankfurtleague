import { describe, expect, it } from "vitest";

import { KONTAKT_EMAIL } from "../brand";
import { SERVER_COPY } from "../serverCopy";
import { renderMail } from "./emailShell";
import { mailFor } from "./mailKinds";

import type { FLGrantData } from "../generated/client/types";

const ADDRESS = "nora.neu@beispielschule.example.org";
const FROM = "2126-04-08T10:30:00+00:00";

const facts = (fields: Partial<FLGrantData>): FLGrantData => ({
  kind: "grant",
  change: "granted",
  stage: "started",
  address: ADDRESS,
  new_address: null,
  effective_from: null,
  concerned: false,
  owner: false,
  ...fields,
});

/** A holder's copy unless `fields` says whom it reaches. */
const built = (fields: Partial<FLGrantData>) => mailFor("grant", facts(fields), { token: null, secret: null, origin: "http://localhost:3000" });

const rendered = (fields: Partial<FLGrantData>) => renderMail(built(fields)).text;

describe("a grant notice", () => {
  /* A started change whose subject says it took effect, or a holder's copy without its security line, still reads plausibly,
     and the holders let pass a change they could stop during its wait. */
  it("gives a holder's copy of an addition's start its subject and the security line", () => {
    const mail = built({ effective_from: FROM });

    expect(mail.subjectLine).toBe(SERVER_COPY.mail.grant.subject.granted);
    expect(renderMail(mail).text).toContain(SERVER_COPY.mail.notYou.security);
  });

  /* A holder told of a change nobody meant has to learn whom to answer; on the owner's own copy the line doubts the
     reader's act. */
  it("leaves the security line off the owner's own copy, and on every other holder's", () => {
    expect(rendered({ effective_from: FROM, owner: true })).not.toContain(SERVER_COPY.mail.notYou.security);
    // The one who handed the role over, or whose session did, is no owner any more.
    expect(rendered({ change: "handover", stage: "completed" })).toContain(SERVER_COPY.mail.notYou.security);
  });

  /* A button to a page without the entry looks right in the mail and leads the reader nowhere. */
  it("links the administrators' page where it shows the reader what the mail tells", () => {
    expect(built({}).button).toBeDefined();
    expect(built({ change: "address", owner: true }).button).toBeDefined();
    expect(built({ change: "address" }).button).toBeUndefined();
    expect(built({ change: "address", owner: true, concerned: true }).button).toBeUndefined();
  });

  /* The address came from the owner and may be mistyped, so this may be a stranger's first word from the league. A
     holder in office gets the same start, where the line's „reply and we delete your data“ is false. */
  it("carries the Art. 21 line and its „Nicht du?“ on the named address's copy of an addition's start alone", () => {
    const [objection] = SERVER_COPY.mail.objection(KONTAKT_EMAIL);
    const notYou = SERVER_COPY.mail.notYou.firstContact;

    expect(rendered({ effective_from: FROM, concerned: true })).toContain(objection);
    expect(rendered({ effective_from: FROM, concerned: true })).toContain(notYou);
    expect(rendered({ effective_from: FROM })).not.toContain(objection);
    expect(rendered({ effective_from: FROM })).not.toContain(notYou);
    expect(rendered({ stage: "withdrawn", concerned: true })).not.toContain(objection);
    expect(rendered({ change: "handover", stage: "completed", concerned: true, owner: true })).not.toContain(notYou);
  });
});

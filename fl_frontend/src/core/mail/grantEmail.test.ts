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
  ...fields,
});

const HOLDER = "henrik.halter@beispielschule.example.org";

const built = (fields: Partial<FLGrantData>, to = ADDRESS) =>
  mailFor("grant", facts(fields), { token: null, secret: null, origin: "http://localhost:3000", to });

const rendered = (fields: Partial<FLGrantData>, to = ADDRESS) => renderMail(built(fields, to)).text;

describe("a grant notice", () => {
  /* A started change whose subject says it took effect, or a holder's copy without its warning, still reads plausibly,
     and the holders let pass a change they could stop during its wait. */
  it.each([
    { change: "handover", subject: SERVER_COPY.mail.grant.subject.handover },
    { change: "granted", subject: SERVER_COPY.mail.grant.subject.granted },
  ] as const)("gives a holder's copy of a $change's start its subject and the warning", ({ change, subject }) => {
    const mail = built({ change, effective_from: FROM }, HOLDER);

    expect(mail.subjectLine).toBe(subject);
    expect(renderMail(mail).text).toContain(SERVER_COPY.mail.grant.warn);
  });

  /* The address came from the owner and may be mistyped, so this may be a stranger's first word from the league. A
     holder in office gets the same start, where the line's „reply and we delete your data“ is false. */
  it("carries the Art. 21 line and its „Nicht du?“ on the named address's copy of an addition's start alone", () => {
    const [objection] = SERVER_COPY.mail.objection(KONTAKT_EMAIL);
    const notYou = SERVER_COPY.mail.notYou.firstContact;

    expect(rendered({ effective_from: FROM })).toContain(objection);
    expect(rendered({ effective_from: FROM })).toContain(notYou);
    expect(rendered({ effective_from: FROM }, HOLDER)).not.toContain(objection);
    expect(rendered({ effective_from: FROM }, HOLDER)).not.toContain(notYou);
    expect(rendered({ stage: "withdrawn" })).not.toContain(objection);
    expect(rendered({ change: "handover", effective_from: FROM })).not.toContain(notYou);
  });
});

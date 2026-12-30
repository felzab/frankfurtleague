import { describe, expect, it } from "vitest";

import { SERVER_COPY } from "../serverCopy";
import { renderMail } from "./emailShell";
import { mailFor } from "./mailKinds";
import { MAIL_SAMPLES } from "./samples";

const WORDS = SERVER_COPY.mail.withdrawalNotice;

describe("the withdrawal's mail", () => {
  // The harm: an administrator takes the person out of a group another entry of theirs still allows, or leaves them in
  // the one they withdrew from.
  it("names a referee's entry, and which groups to leave where another entry still allows WhatsApp", () => {
    const textOfCase = (key: string) => {
      const sample = MAIL_SAMPLES.withdrawal_notice.cases.find((one) => one.key === key);
      if (sample === undefined) throw new Error(`no sample ${key}`);
      return renderMail(mailFor("withdrawal_notice", sample.data, { token: null, secret: null, origin: "http://localhost:3000" })).text;
    };
    const everywhere = textOfCase("withdrawn");
    const elsewhere = textOfCase("withdrawn_schiedsrichter");

    expect([everywhere.includes(WORDS.act.whatsapp), everywhere.includes(WORDS.whatsappElsewhere)]).toStrictEqual([true, false]);
    expect([elsewhere.includes(WORDS.act.whatsapp), elsewhere.includes(WORDS.whatsappElsewhere)]).toStrictEqual([false, true]);
    expect(elsewhere).toContain("als Schiedsrichterin oder Schiedsrichter widerrufen");
  });
});

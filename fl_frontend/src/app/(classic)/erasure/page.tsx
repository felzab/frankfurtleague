import { cache } from "react";
import { redirect } from "next/navigation";

import { boxRulesOf } from "@/core/action";
import { erasureLinkStands } from "@/core/auth/accounts";
import { getAccountSession } from "@/core/auth/guards";
import { passkeysOf } from "@/core/auth/passkeys";
import { withReturnAddress } from "@/core/auth/returnAddress";
import { readRequestSession } from "@/core/auth/session";
import { ACCOUNT_COPY } from "@/core/copy/account";
import { COPY } from "@/core/copy/shared";
import { formatNumber } from "@/core/format";
import { mailedLinkToken } from "@/core/mailedLink";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getSubjectSession } from "@/core/subject";
import { getErasureView } from "@/features/account/queries";
import { personName } from "@/features/spieler/spielerName";
import { linkInvalid } from "@/kit/mailedLinkState";
import { mailedMetadata } from "@/kit/mailedMetadata";
import { MailedPage } from "@/kit/MailedPage";
import { TO_ACCOUNT } from "@/kit/StatusCard";

import { eraseAccount } from "./eraseAccount";

import type { Copy, Words } from "@/core/copy";
import type { FLAccountErasureViewResponse } from "@/core/generated/client/types";
import type { Fact } from "@/kit/Facts";
import type { MailedState } from "@/kit/MailedPage";
import type { Metadata } from "next";

export async function generateMetadata(): Promise<Metadata> {
  return mailedMetadata(ROUTES.accountErasure, readState());
}

const WORDS = SERVER_COPY.accountErasure;
const ENTRIES = ACCOUNT_COPY.entries;

/** No already-done state: the library spends the token as the account goes, so a link opened again reads as no longer valid. */
export default function AccountErasurePage() {
  return <MailedPage page={readState()} />;
}

const readState = cache(async (): Promise<MailedState> => {
  const token = await mailedLinkToken();
  // Judged before the session: a spent, lapsed or unknown link is a dead end a sign-in cannot repair.
  if (token === null || !(await erasureLinkStands(token))) return { state: "end", ...linkInvalid(TO_ACCOUNT) };

  // A signed-out browser signs in and returns to this page, whose cookie holds the token past the sign-in.
  const link = ROUTES.accountErasure.path();
  const subject = await getSubjectSession();
  if (subject === null) {
    return {
      state: "end",
      tone: "info",
      title: COPY.page.accountErasure,
      next: { label: COPY.shared.verb.signIn, href: withReturnAddress(ROUTES.signIn.path(), link) },
    };
  }

  // Uncaught: without the list the page cannot say what goes, so a failed read reaches the error boundary.
  const [view, served, account] = await Promise.all([getErasureView(), readRequestSession(), getAccountSession()]);
  // By the grant the address holds, never `subject.isAdmin`, which needs a passkey's session and would drop the touch
  // from an administrator's code session; no other account holds a passkey to count.
  const granted = subject.records.admin_tier !== null;
  const passkeys = granted && served !== null ? (await passkeysOf(served.user.id)).length : 0;

  // The account's guard refuses an administrator's code session, which the press's touch replaces, so one holding no
  // passkey signs in afresh by the landing, which owes the passkey step, rather than meet a question its press refuses.
  if (account === null && passkeys === 0) redirect(withReturnAddress(ROUTES.signInLanding.path(), link));

  return {
    state: "question",
    title: COPY.page.accountErasure,
    facts: factsOf(subject.email, passkeys, view),
    sentence: WORDS.question,
    run: eraseAccount,
    rules: boxRulesOf(eraseAccount),
    acts: { primary: COPY.page.accountErasure, destroys: true },
    carry: { token, holder: subject.email },
    // An administrator touches a passkey at the press, on a passkey's session or a mailed code's alike.
    ...(granted ? { touch: { holder: subject.email } } : {}),
  };
});

function factsOf(email: string, passkeys: number, view: FLAccountErasureViewResponse): Fact[] {
  const { spieler, schiedsrichter, seats, bewerbungen, registrierungen, address_change, admin_tier, tells_the_holders } = view;
  // One row per label, so the list reads each kind of record once: two seats held as one role name both under it.
  const records = new Map<Copy, Words[]>();
  const add = (label: Copy, record: Words) => records.set(label, [...(records.get(label) ?? []), record]);

  if (spieler !== null) add(ENTRIES.spieler, { record: personName(spieler) });
  for (const { name } of schiedsrichter) add(ENTRIES.schiedsrichter, { record: name });
  for (const { seat, team_name, saison_id } of seats) {
    add(ENTRIES.seats([seat]), ENTRIES.teamSaison({ record: team_name }, COPY.shared.saisonName(saison_id)));
  }
  for (const { seat, saison_id } of bewerbungen) add(ENTRIES.seats([seat]), ENTRIES.bewerbung(COPY.shared.saisonNameBound(saison_id)));
  for (const { team_name, saison_id } of registrierungen) {
    add(ENTRIES.spieler, ENTRIES.registrierung(team_name === null ? null : { record: team_name }, COPY.shared.saisonNameBound(saison_id)));
  }

  const count = (label: Copy, figure: number): Fact[] =>
    figure === 0 ? [] : [{ label, value: { record: formatNumber(figure) }, figures: true }];

  return [
    { label: COPY.shared.emailAddress, value: { record: email, address: true } },
    ...count(COPY.shared.passkeys, passkeys),
    ...[...records].map(([label, held]): Fact => ({
      label,
      value: held.length === 1 && held[0] !== undefined ? held[0] : ENTRIES.several(held),
    })),
    ...count(COPY.shared.erasureCount.addressChanges, address_change),
    ...(admin_tier === null ? [] : [{ label: COPY.shared.erasureCount.grant, value: COPY.shared.administration }]),
    // An erased grant is told to every administrator who remains, and so is the end of a holder's change its new mailbox
    // confirmed.
    ...(admin_tier === null && !tells_the_holders ? [] : [{ label: COPY.shared.facts.mailTo, value: COPY.shared.holders }]),
  ];
}

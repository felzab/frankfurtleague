import { COPY } from "@/core/copy/shared";
import { MAIL_SAMPLES } from "@/core/mail/samples";
import { SERVER_COPY } from "@/core/serverCopy";

import type { Copy } from "@/core/copy";
import type { Role } from "@/core/roles";

export type MailKind = keyof typeof MAIL_SAMPLES;

const WORDS = SERVER_COPY.adminMails;

type Cases = Readonly<Partial<Record<string, Copy>>>;

const KIND: Readonly<Record<MailKind, { readonly name: Copy; readonly occasion?: Copy; readonly recipients?: Copy; readonly cases?: Cases }>> =
  WORDS.kind;

export const ROLE_OPTIONS: ReadonlyArray<{ id: Role["kind"]; label: Copy }> = [
  { id: "kontakt", label: COPY.team.kontakte },
  { id: "schiedsrichter", label: COPY.shared.schiedsrichter },
  { id: "spieler", label: COPY.shared.spieler },
  { id: "administration", label: COPY.shared.administration },
];

export function wordsOf(kind: MailKind): { name: Copy; occasion: Copy | null; recipients: Copy; cases?: Cases } {
  const { name, occasion = null, recipients, cases } = KIND[kind];
  const roles = ROLE_OPTIONS.filter(({ id }) => MAIL_SAMPLES[kind].roles.includes(id));
  return {
    name,
    occasion,
    recipients: recipients ?? (roles.length === ROLE_OPTIONS.length ? WORDS.person : COPY.shared.line(roles.map(({ label }) => label))),
    cases,
  };
}

import "server-only";

import { ROUTES } from "../routes";
import { SERVER_COPY } from "../serverCopy";

import type { Copy } from "../copy";
import type { FLGrantData } from "../generated/client/types";
import type { Mail, Paragraph } from "./emailShell";
import type { MailOrigin } from "./mailKinds";

const WORDS = SERVER_COPY.mail.grant;
// A paragraph here rather than the audience `security`'s last line, since that audience sends from the sign-in's address.
const NOT_YOU = SERVER_COPY.mail.notYou.security;

function subjectOf({ change, stage }: FLGrantData): Copy {
  if (stage === "withdrawn") return WORDS.subject.withdrawn;

  return change === "address" && stage === "completed" ? WORDS.subject.addressCompleted : WORDS.subject[change];
}

/** The lead to the person the notice is about, who reads of their own access or address. */
function concernedLeadOf({ change, stage, new_address }: FLGrantData): Copy {
  const own = WORDS.lead.concerned;
  const next = new_address ?? WORDS.unnamedNewAddress;

  switch (change) {
    case "revoked":
      return own.revoked;
    case "granted":
      return stage === "withdrawn" ? own.withdrawn.granted : own.granted;
    case "handover":
      return own.handover;
    case "address":
      if (stage === "completed") return own.addressCompleted(next);
      return stage === "withdrawn" ? own.withdrawn.address : own.address(next);
  }
}

function leadOf({ change, stage, address, new_address }: FLGrantData): Copy {
  const named = address ?? WORDS.unnamedAddress;
  // An address change's alone, and masked: a holder learns which mailbox moves, and not all of where to.
  const next = new_address ?? WORDS.unnamedNewAddress;

  switch (change) {
    case "revoked":
      return WORDS.lead.revoked(named);
    case "granted":
      return stage === "withdrawn" ? WORDS.lead.withdrawn.granted(named) : WORDS.lead.granted(named);
    case "handover":
      return WORDS.lead.handover(named);
    case "address":
      if (stage === "completed") return WORDS.lead.addressCompleted(named, next);
      if (stage !== "withdrawn") return WORDS.lead.address(named, next);
      return new_address === null ? WORDS.lead.withdrawn.addressKept(named) : WORDS.lead.withdrawn.address(named, new_address);
  }
}

/**
 * The named address's copy of an addition's start, perhaps mistyped, carries the Art. 21 line and the instruction in place
 * of the security line, and the owner's own copy carries neither.
 */
export function buildGrantEmail(data: FLGrantData, { origin }: MailOrigin): Mail {
  const { effective_from: effectiveFrom, concerned, owner } = data;
  const firstContact = data.change === "granted" && data.stage === "started" && concerned;
  const effectWords = firstContact ? WORDS.opensFrom : WORDS.effectiveFrom;
  const takesEffect: Paragraph[] = effectiveFrom === null ? [] : [[effectWords(effectiveFrom)]];
  // A waiting change of an address stands on the page for the owner alone, and never one of their own.
  const onThePage = data.stage === "started" && (data.change !== "address" || (owner && !concerned));
  const closing: Paragraph[] = firstContact ? [[WORDS.instruction]] : owner ? [] : [[NOT_YOU]];

  return {
    audience: firstContact ? "firstContact" : "notice",
    subjectLine: subjectOf(data),
    origin,
    paragraphs: [[concerned ? concernedLeadOf(data) : leadOf(data)], ...takesEffect, ...closing],
    ...(onThePage ? { button: { label: WORDS.button, href: `${origin}${ROUTES.adminAdministrators.path()}` } } : {}),
  };
}

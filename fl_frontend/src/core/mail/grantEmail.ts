import "server-only";

import { ROUTES } from "../routes";
import { SERVER_COPY } from "../serverCopy";

import type { Copy } from "../copy";
import type { FLGrantData } from "../generated/client/types";
import type { Mail, Paragraph } from "./emailShell";
import type { MailRecipient } from "./mailKinds";

const WORDS = SERVER_COPY.mail.grant;

function subjectOf({ change, stage }: FLGrantData): Copy {
  if (change === "revoked") return WORDS.subject.revoked;
  if (stage === "withdrawn") return WORDS.subject.withdrawn;
  // No pass runs when an addition's wait ends, so the backend never completes one: its lead keeps the start's words too.
  if (stage === "started" || change === "granted") return WORDS.subject[change];

  return WORDS.subject.completed[change];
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
      if (stage === "completed") return own.completed.handover;
      return stage === "withdrawn" ? own.withdrawn.handover : own.handover;
    case "address":
      if (stage === "completed") return own.completed.address(next);
      if (stage !== "withdrawn") return own.address(next);
      return new_address === null ? own.withdrawn.addressKept : own.withdrawn.address(new_address);
  }
}

function leadOf({ change, stage, address, new_address }: FLGrantData): Copy {
  const named = address ?? WORDS.unnamedAddress;
  // The lead's object, after „an“: an erased address reads lower-case there.
  const object = address ?? WORDS.unnamedTarget;
  // An address change's alone, and masked: a holder learns which mailbox moves, and not all of where to.
  const next = new_address ?? WORDS.unnamedNewAddress;

  switch (change) {
    case "revoked":
      return WORDS.lead.revoked(named);
    case "granted":
      return stage === "withdrawn" ? WORDS.lead.withdrawn.granted(named) : WORDS.lead.granted(named);
    case "handover":
      if (stage === "completed") return WORDS.lead.completed.handover(named);
      return stage === "withdrawn" ? WORDS.lead.withdrawn.handover(object) : WORDS.lead.handover(object);
    case "address":
      if (stage === "completed") return WORDS.lead.completed.address(named, next);
      if (stage !== "withdrawn") return WORDS.lead.address(named, next);
      return new_address === null ? WORDS.lead.withdrawn.addressKept(named) : WORDS.lead.withdrawn.address(named, new_address);
  }
}

/**
 * An addition's start is the named address's first contact, and the owner may have mistyped it, so that copy alone
 * carries the Art. 21 line and, in place of the holders' warning, the instruction. The owner's own copy carries no
 * warning, since the Leitung it sends a reader to is the owner.
 */
export function buildGrantEmail(data: FLGrantData, { origin }: MailRecipient): Mail {
  const { effective_from: effectiveFrom, concerned, owner } = data;
  const takesEffect: Paragraph[] = effectiveFrom === null ? [] : [[WORDS.effectiveFrom(effectiveFrom)]];
  const firstContact = data.change === "granted" && data.stage === "started" && concerned;
  const closing: Paragraph[] = firstContact ? [[WORDS.instruction]] : owner ? [] : [[WORDS.warn]];

  return {
    audience: firstContact ? "firstContact" : "notice",
    subjectLine: subjectOf(data),
    origin,
    paragraphs: [[concerned ? concernedLeadOf(data) : leadOf(data)], ...takesEffect, ...closing],
    ...(data.stage === "started" ? { button: { label: WORDS.button, href: `${origin}${ROUTES.adminAdministrators.path()}` } } : {}),
  };
}

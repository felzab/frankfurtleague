import "server-only";

import { cache } from "react";

import { asSignInIdentifier } from "./emailAddress";
import { refusedAs } from "./errors";
import { identityGetSignIn, identityGetSubject } from "./generated/client/sdk";
import { logger } from "./logging";
import { runWithIncomingTrace } from "./traceScope";

import type { Code, FLSignInResponse } from "./generated/client/types";
import type { SubjectSession } from "./subject";

/** The refusal of a payload the backend does not accept: here, an address no rule of its own accepts. */
const PAYLOAD_REFUSED: ReadonlySet<Code> = new Set<Code>(["payload_refused"]);

/**
 * One folded mailbox's records and grant, throwing on every backend failure; one render shares one read, and outside a
 * render nothing is kept.
 */
export const lookUpSubject = cache((email: string): Promise<SubjectSession["records"]> =>
  // Under the edge's trace, since a render's first guard reaches here before any scope opens; the wrapper reads the
  // request, which Next refuses in an `after()` and in a scheduler pass, so neither may call this.
  runWithIncomingTrace(() => identityGetSubject({ email })),
);

/** What the sign-in gate decides on for one mailbox: its two record flags, its ban and its grant. */
export type SignInRecords = FLSignInResponse;

/**
 * Its own read rather than the subject's, so only a sign-in and the hourly pass pay for the two collections `account`
 * reads beyond the subject's three; it throws on every backend failure.
 */
export const lookUpSignIn = cache(
  // The address in the body, as in the subject's read: a URL carrying one reaches the edge's access line.
  (email: string): Promise<SignInRecords> => identityGetSignIn({ email }),
);

/**
 * A ban and an address holding nothing are one `refused`, which no caller tells apart; a sender that answers the person
 * before it knows the outcome answers every other verdict exactly as `admitted`.
 */
export type SignInVerdict = "admitted" | "refused" | "failed";

/**
 * Whether a sign-in may be offered to this address, whichever sender asks: the whole gate, never spelled a second
 * time. It never throws.
 */
export async function mayReceiveSignIn(identifier: string): Promise<SignInVerdict> {
  const email = asSignInIdentifier(identifier);
  let signIn: SignInRecords;

  // Behind the sign-in action's response the request scope still bounds the read, so a spent
  // deadline refuses it unsent and lands below.
  try {
    signIn = await lookUpSignIn(email);
  } catch (failed) {
    // Closed, for an administrator too: a sign-in past a failed read would defeat the ban. The person
    // cannot tell this from an unknown address, so the line is the only signal, carrying the name alone.
    const refused = refusedAs(failed, PAYLOAD_REFUSED);
    logger.error(refused ? "auth.sign_in_gate_address_refused" : "auth.sign_in_gate_failed", undefined, {
      name: failed instanceof Error ? failed.name : "unknown",
    });
    return "failed";
  }

  return signInVerdictOf(signIn);
}

/** The gate over an answer already read, where no round trip may run. */
export function signInVerdictOf(signIn: SignInRecords): Exclude<SignInVerdict, "failed"> {
  // Ahead of every record and the grant: a barred address still holding a seat, awaiting a
  // confirmation or holding a grant written in the database directly is offered nothing.
  if (signIn.barred) return "refused";

  if (signIn.admin_tier !== null) return "admitted";

  // `account` and never a Funktion: a person whose only record grants no panel still has a consent to take back, and a
  // pending mailbox signs in to be told its confirmation is outstanding.
  return signIn.account || signIn.unconfirmed ? "admitted" : "refused";
}

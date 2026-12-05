import "server-only";

import { COPY } from "../copy/shared";
import { formatInstant } from "../format";
import { ROUTES } from "../routes";
import { SERVER_COPY } from "../serverCopy";

import type { FLPasskeyData } from "../generated/client/types";
import type { Mail } from "./emailShell";
import type { MailOrigin } from "./mailKinds";

/** A passkey set up or deleted, by its kind, around the moment; nothing here names a row or a device. */
export function buildPasskeyEmail({ kind, instant }: FLPasskeyData, { origin }: MailOrigin): Mail {
  const words = kind === "passkey_added" ? SERVER_COPY.mail.passkeyAdded : SERVER_COPY.mail.passkeyRemoved;

  return {
    audience: "security",
    subjectLine: words.subject,
    origin,
    paragraphs: [[words.lead(formatInstant(instant))]],
    // The one place either event can be acted on.
    button: { label: COPY.shared.end.toAccount, href: `${origin}${ROUTES.accountSecurity.path()}` },
  };
}

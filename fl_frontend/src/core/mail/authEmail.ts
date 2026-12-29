import "server-only";

import { SERVER_COPY } from "../serverCopy";
import { CODE_VALIDITY_MINUTES } from "../signInCode";

import type { Copy } from "../copy";
import type { FLAddressCodeData } from "../generated/client/types";
import type { Mail } from "./emailShell";

const WORDS = SERVER_COPY.mail.signInCode;

// No button: a link that carried the code would sign in whoever opened a forwarded message, and one
// without it opens a second `/signin` holding none of the step the reader is standing in.
export function buildCodeEmail(code: string, origin: string): Mail {
  return codeMail(code, origin, { audience: "signIn", ...WORDS });
}

/** The code either mailbox of a person's own address change is mailed, naming no other address: the change may be somebody else's. */
export function buildAddressCodeEmail({ mailbox }: FLAddressCodeData, code: string, origin: string): Mail {
  return codeMail(code, origin, { audience: "security", ...SERVER_COPY.mail.addressCode[mailbox] });
}

function codeMail(code: string, origin: string, words: { audience: Mail["audience"]; subject: Copy; lead: Copy }): Mail {
  return {
    audience: words.audience,
    subjectLine: words.subject,
    origin,
    paragraphs: [[words.lead]],
    block: { code },
    // The host a relay page cannot wear, read off the serving origin the code signs in on: a code typed into anything
    // but this site's own form is the one way it leaks.
    afterBlock: [[WORDS.validity(CODE_VALIDITY_MINUTES), WORDS.onlyHere(new URL(origin).host)]],
  };
}

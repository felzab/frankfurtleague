// Server-only, so no client module imports these schemas: built at module level, they would ship Zod to its page.
import "server-only";

import { z } from "zod";

import { asSignInIdentifier, isDeliverableAddress, KONTAKT_EMAIL_MAX_LENGTH } from "@/core/emailAddress";

/**
 * The sign-in library's own primitive rather than a copy of its pattern: `better-auth` checks a
 * code's address with `z.email()`.
 */
const SIGN_IN_LIBRARY_EMAIL = z.email();

/** Asked of the folded address: the sign-in hands the library that form and no other. */
function isSignInLibraryAddress(value: string): boolean {
  return SIGN_IN_LIBRARY_EMAIL.safeParse(value).success;
}

/**
 * An address box's rule, which `SignInAddressSchema` narrows for an address a person signs in at. It carries no
 * message of its own, so the action builder words every refusal on the box through the German map: a schema's own
 * message is past the map, and answers the unexpected line. The browser's `type=email` takes addresses this refuses, a
 * host with no dot among them, so this answer is the one such an address meets.
 */
export const SignInPayloadSchema = z.object({
  email: z
    .string()
    // Pydantic strips before it validates, so a pasted trailing space is an address the API takes.
    .trim()
    // Ahead and ending the judgement: the ceiling is a line of its own.
    .max(KONTAKT_EMAIL_MAX_LENGTH, { abort: true })
    // The ASCII local part and the special-use domains are in this predicate too, each worded alike here.
    .refine(isDeliverableAddress),
});

/**
 * An address a person will sign in at, the sign-in's own box among them: the box's rule and the sign-in library's own.
 * The API takes addresses the library refuses, and the library mails such an address no code, so a sign-in there is
 * refused on its box, a grant there would admit nobody and a change onto it would lock its person out. A ban and an
 * erasure name an address that may already stand on file, and keep the box's rule.
 */
export const SignInAddressSchema = SignInPayloadSchema.shape.email.refine((email) => isSignInLibraryAddress(asSignInIdentifier(email)));

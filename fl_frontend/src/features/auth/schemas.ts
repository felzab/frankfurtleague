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
 * No message of its own, since the action builder words every refusal on the box through the German map, and a
 * schema's own message answers the unexpected line.
 */
export const AddressSchema = z
  .string()
  // Pydantic strips before it validates, so a pasted trailing space is an address the API takes.
  .trim()
  // Ahead and ending the judgement: the ceiling is a line of its own.
  .max(KONTAKT_EMAIL_MAX_LENGTH, { abort: true })
  // The ASCII local part and the special-use domains are in this predicate too, each worded alike here.
  .refine(isDeliverableAddress)
  // Zod's metadata, which `z.toJSONSchema` copies into the box's shape and a schema refined from this one inherits, since
  // a refine states no format and its refusal would otherwise name no example.
  .meta({ format: "email" });

/**
 * The library mails no code to an address it refuses though the API takes it, so a sign-in, a grant or a change onto
 * such an address is refused here, while a ban and an erasure, naming one that may stand on file, keep the box's rule.
 */
export const SignInAddressSchema = AddressSchema.refine((email) => isSignInLibraryAddress(asSignInIdentifier(email)));

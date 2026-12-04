import "server-only";

import { APIError } from "better-auth/api";
import { MongoServerError } from "mongodb";

import { DUPLICATE_KEY } from "./signInRows";

import type { GenericEndpointContext } from "better-auth";

/** `body.response.id` read without trusting the body's shape, which is whatever the caller posted. */
export function declaredCredentialId(ctx: { readonly body?: unknown }): unknown {
  const response: unknown = typeof ctx.body === "object" && ctx.body !== null ? Reflect.get(ctx.body, "response") : undefined;
  return typeof response === "object" && response !== null ? Reflect.get(response, "id") : undefined;
}

/** A second row for a credential the unique index already holds one of. */
export function isDuplicateCredential(failed: unknown): boolean {
  return failed instanceof MongoServerError && failed.code === DUPLICATE_KEY && "credentialID" in (failed.keyPattern ?? {});
}

class CeremonyNamedNoCredential extends Error {
  override name = "CeremonyNamedNoCredential";
}

/**
 * The credential a finished passkey ceremony proved. The assertion looked its row up by this id and
 * verified the signature against that row's key; the registration's is held to the attested id in
 * `registration.afterVerification`, the verifier comparing the two nowhere.
 */
export function ceremonyCredentialId(ctx: Pick<GenericEndpointContext, "body">): string {
  const declared = declaredCredentialId(ctx);
  if (typeof declared !== "string" || declared === "") throw new CeremonyNamedNoCredential();

  return declared;
}

/**
 * The passkey plugin's challenge cookie, named in its options from here: the cookie it writes is the one the reads
 * below take, whatever its default becomes.
 */
export const PASSKEY_CHALLENGE_COOKIE = "better-auth-passkey";

/**
 * The challenge row the ceremony's cookie names, as the options request stored it, or `null` where there is none to
 * read: left to the plugin, which refuses a missing or spent challenge itself.
 */
async function challengeOf(ctx: GenericEndpointContext): Promise<{ readonly value: string; readonly createdAt: Date } | null> {
  const token = await ctx.getSignedCookie(ctx.context.createAuthCookie(PASSKEY_CHALLENGE_COOKIE).name, ctx.context.secret);
  if (typeof token !== "string" || token === "") return null;
  return ctx.context.internalAdapter.findVerificationValue(token);
}

/**
 * When this ceremony's options were issued, read before the plugin spends the challenge: the moment the enrolment's
 * options request was judged, which its verify call is held to. `null` where no challenge stands.
 */
export async function challengeIssuedAt(ctx: GenericEndpointContext): Promise<Date | null> {
  const challenge = await challengeOf(ctx);
  if (challenge === null) return null;
  const issued = new Date(challenge.createdAt);
  return Number.isFinite(issued.getTime()) ? issued : null;
}

/**
 * A signed-in page's challenge names its account, and the plugin checks the credential, never whose:
 * another account's passkey would sign that account in and end the page's session.
 */
export async function refuseAnotherAccountsPasskey(ctx: GenericEndpointContext): Promise<void> {
  const challenge = await challengeOf(ctx);
  if (challenge === null) return;

  const parsed: unknown = JSON.parse(challenge.value);
  const userData: unknown = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "userData") : undefined;
  const expected: unknown = typeof userData === "object" && userData !== null ? Reflect.get(userData, "id") : undefined;
  if (typeof expected !== "string" || expected === "") return;

  const credentialID = declaredCredentialId(ctx);
  if (typeof credentialID !== "string" || credentialID === "") return;

  const answered = await ctx.context.adapter.findOne<{ userId: string }>({
    model: "passkey",
    where: [{ field: "credentialID", value: credentialID }],
  });
  if (answered !== null && answered.userId !== expected) throw APIError.fromStatus("UNAUTHORIZED");
}

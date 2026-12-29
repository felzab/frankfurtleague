import { describe, expect, it } from "vitest";

import { ROUTES } from "@/core/routes";
import { serveBackend } from "@/test-support/backend";
import { forgottenLinks } from "@/test-support/nextRequest";
import { signedInRequest } from "@/test-support/session";
import { thrownRedirect } from "@/test-support/thrownRedirect";

import { LINK_INVALID } from "./ends";

const TOKEN = "tok_abc";
const NEW = "neu@schule.example.org";

const backend = serveBackend(({ method, path, body }) => {
  if (method !== "POST" || (body as { token?: string } | undefined)?.token !== TOKEN) return undefined;
  if (path === "/address_change/address") return { email: NEW };
  return path === "/address_change/confirmation/stop" ? new Response(null, { status: 204 }) : undefined;
});
// Nobody signed in: the link's token is the press's whole credential.
const { arriveAs } = signedInRequest(null);

const { answerAddressChange, stopAddressChange } = await import("./answers");

// The harm: an account opened between the view and the press is this press's alone to refuse, and without it the change
// takes effect onto an address that already belongs to an account of its own.
describe("the new mailbox's press, an account standing at the new address", () => {
  it("is refused as the link no longer valid, and nothing is posted", async () => {
    await arriveAs({ email: NEW });
    await arriveAs(null);

    expect(await answerAddressChange({ token: TOKEN, act: "primary" })).toStrictEqual({ ok: true, value: LINK_INVALID });
    expect(backend.sent.map(({ method, path }) => `${method} ${path}`)).toStrictEqual(["POST /address_change/address"]);
  });
});

// The harm: a later visitor of a shared browser meets the link, which the stop uses as an answer does.
describe("the address on file's stop", () => {
  it("forgets the link on the page's own path before it leads to the stopped end", async () => {
    expect((await thrownRedirect(stopAddressChange({ token: TOKEN }))).address).toBe(`${ROUTES.addressChangeDone.path()}?end=stopped`);
    expect(forgottenLinks()).toStrictEqual([{ value: undefined, path: ROUTES.addressChangeConfirmation.path() }]);
  });
});

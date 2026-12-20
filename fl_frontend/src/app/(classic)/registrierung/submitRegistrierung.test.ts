import { describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { IDEMPOTENCY_KEY_FIELD, IDEMPOTENCY_KEY_HEADER } from "@/core/idempotencyKey";
import { ROUTES } from "@/core/routes";
import { TURNSTILE_FIELD } from "@/core/turnstileToken";
import { serveBackend, serveHost } from "@/test-support/backend";
import { doubleNextRequest, forgottenLinks } from "@/test-support/nextRequest";
import { posted } from "@/test-support/posted";
import { thrownRedirect } from "@/test-support/thrownRedirect";

/** What Cloudflare's published test site key mints (https://developers.cloudflare.com/turnstile/troubleshooting/testing/). */
const BOT_CHECK_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

const siteverify = serveHost("https://challenges.cloudflare.com", ({ method, url, body }) =>
  method === "POST" && url.pathname === "/turnstile/v0/siteverify" && (body as { response?: string }).response === BOT_CHECK_TOKEN
    ? { success: true, "error-codes": [] }
    : undefined,
);
const backend = serveBackend(({ method, path }) =>
  method === "POST" && path === "/registrierungen" ? new Response(null, { status: 204 }) : undefined,
);
doubleNextRequest();

const { submitRegistrierung } = await import("./submitRegistrierung");

const KEY = "3f2b8c1e-7a4d-4e6f-9b1a-2c3d4e5f6a7b";
const TOKEN = "not-a-real-token";

const BOXES: Readonly<Record<string, string>> = {
  act: "primary",
  token: TOKEN,
  [IDEMPOTENCY_KEY_FIELD]: KEY,
  [TURNSTILE_FIELD]: BOT_CHECK_TOKEN,
  first_name: "Mia",
  last_name: "Sommer",
  email: "mia@schule.example.org",
  nummer: "",
  position: "",
  stufe: "",
  spielordnung_accepted: "on",
};

describe("the registration a press sends", () => {
  // The harm: a press whose answer was lost, sent again under another key, is a second registration and a second mail;
  // an untouched optional box sent as "" is refused by the write's pattern, on a box the pupil never filled in.
  it("sends the form's replay key and the boxes as the write spells them, forgets the link once done, and leads on", async () => {
    expect((await thrownRedirect(submitRegistrierung(posted(BOXES)))).address).toBe(ROUTES.registrierungDone.path());

    expect(siteverify).toHaveLength(1);
    expect(backend.sent.map(({ method, path }) => `${method} ${path}`)).toStrictEqual(["POST /registrierungen"]);
    expect(backend.sent[0]?.headers.get(IDEMPOTENCY_KEY_HEADER)).toBe(KEY);
    expect(backend.sent[0]?.body).toStrictEqual({
      token: TOKEN,
      first_name: "Mia",
      last_name: "Sommer",
      email: "mia@schule.example.org",
      nummer: null,
      position: null,
      stufe: null,
      spielordnung_accepted: true,
    });
    // The next person at a shared browser opening the plain address meets no earlier pupil's link: its cookie is
    // deleted on the registration's own path, the path it was set on.
    expect(forgottenLinks()).toStrictEqual([{ value: undefined, path: ROUTES.registrierung.path() }]);
  });

  // The harm: a press without the Spielordnung's tick reaches the write, whose refusal no box words.
  it("sends nothing for a registration whose Spielordnung box is left empty, marking the box", async () => {
    const { spielordnung_accepted: _, ...unticked } = BOXES;

    expect(await submitRegistrierung(posted(unticked))).toStrictEqual({
      ok: false,
      fieldErrors: { spielordnung_accepted: COPY.shared.field.required },
    });
    expect(backend.sent).toStrictEqual([]);
  });
});

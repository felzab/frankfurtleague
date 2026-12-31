import { describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { IDEMPOTENCY_KEY_FIELD, IDEMPOTENCY_KEY_HEADER } from "@/core/idempotencyKey";
import { TURNSTILE_FIELD } from "@/core/turnstileToken";
import { serveBackend, serveHost } from "@/test-support/backend";
import { doubleNextRequest } from "@/test-support/nextRequest";
import { posted } from "@/test-support/posted";

import { SUBMITTED } from "./ends";

const TOKEN = "token";

const siteverify = serveHost("https://challenges.cloudflare.com", ({ method, url, body }) =>
  method === "POST" && url.pathname === "/turnstile/v0/siteverify" && (body as { response?: string } | undefined)?.response === TOKEN
    ? { success: true, "error-codes": [] }
    : undefined,
);
const backend = serveBackend(({ method, path }) =>
  method === "POST" && path === "/bewerbungen" ? new Response(null, { status: 204 }) : undefined,
);
// The public lane reads no sign-in, but it reads the request.
doubleNextRequest();

const { submitBewerbung } = await import("./submitBewerbung");
const { boxRulesOf } = await import("@/core/action");

const KEY = "3f2b8c1e-7a4d-4e6f-9b1a-2c3d4e5f6a7b";
const TEAM = "6890a1b2c3d4e5f607190002";

const seat = (name: string, first: string, phone: string) => ({
  [`kontakte.${name}.first_name`]: first,
  [`kontakte.${name}.last_name`]: "Muster",
  [`kontakte.${name}.email`]: `${first.toLowerCase()}@schule.example.org`,
  [`kontakte.${name}.phone`]: phone,
});

const BOXES: Readonly<Record<string, string>> = {
  act: "primary",
  saison_id: "2027",
  [IDEMPOTENCY_KEY_FIELD]: KEY,
  [TURNSTILE_FIELD]: TOKEN,
  team_id: TEAM,
  stufengroesse: "90",
  "kontakte.trainer_is_also": "",
  ...seat("trainer", "Tina", "069 90009010"),
  ...seat("ansprechperson", "Anna", "069 90009020"),
  ...seat("stellvertretung", "Stefan", "069 90009030"),
  "trikot.existing_set": "",
  "trikot.wunschfarbe": "rot",
  "kader.expected_size": "16",
  "kader.good_spieler": "3",
  wunschgegner: "",
};

const body = () => backend.sent[0]?.body as Record<string, Record<string, unknown>>;

describe("the application a press sends", () => {
  // The harm: the write refuses a Trainer differing from the seat they also hold as a drifted client, naming no box.
  it("fills the Trainer who also holds another seat from that seat's boxes", async () => {
    const boxes = Object.fromEntries(Object.entries(BOXES).filter(([name]) => !name.startsWith("kontakte.trainer.")));
    await submitBewerbung(posted({ ...boxes, "kontakte.trainer_is_also": "ansprechperson" }));

    const { kontakte } = body();
    // Spelled out, since a contact's two names swapped are as good a payload.
    expect(kontakte?.["trainer"]).toMatchObject({ first_name: "Anna", last_name: "Muster" });
    expect(kontakte?.["ansprechperson"]).toStrictEqual(kontakte?.["trainer"]);
    expect(kontakte?.["trainer_is_also"]).toBe("ansprechperson");
  });

  // The harm: a school with no Trainer yet names some other person to get past the form, who is then mailed for a seat not theirs.
  it("sends no Trainer where the school has none yet", async () => {
    const boxes = Object.fromEntries(Object.entries(BOXES).filter(([name]) => !name.startsWith("kontakte.trainer.")));
    expect(await submitBewerbung(posted({ ...boxes, "kontakte.trainer_is_also": "none" }))).toStrictEqual({ ok: true, value: SUBMITTED });

    expect(body()["kontakte"]).toMatchObject({ trainer: null, trainer_is_also: null });
  });

  // The harm: a press whose answer was lost, sent again under another key, is a second application and three more mails.
  it("sends the form's replay key", async () => {
    expect(await submitBewerbung(posted(BOXES))).toStrictEqual({ ok: true, value: SUBMITTED });

    // The write mails three addresses its sender names, so a lane that asks no bot check lets a script mail strangers.
    expect(siteverify).toHaveLength(1);
    expect(backend.sent.map(({ method, path }) => `${method} ${path}`)).toStrictEqual(["POST /bewerbungen"]);
    expect(backend.sent[0]?.headers.get(IDEMPOTENCY_KEY_HEADER)).toBe(KEY);
  });
});

describe("a press the action stops", () => {
  // The harm: the picker left empty reaches the write, whose refusal names no box this form shows: the stale-page line.
  it("holds the picker to a pick while no new school is named", async () => {
    const { team_id: _, ...boxes } = BOXES;
    expect(boxRulesOf(submitBewerbung)["team_id"]?.required).toBe(true);

    expect(await submitBewerbung(posted(boxes))).toStrictEqual({ ok: false, fieldErrors: { team_id: COPY.shared.field.required } });
    expect(backend.sent).toHaveLength(0);
  });
});

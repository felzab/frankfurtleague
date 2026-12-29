import { beforeEach, describe, expect, it } from "vitest";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { SERVER_COPY } from "@/core/serverCopy";
import { serveBackend } from "@/test-support/backend";
import { posted } from "@/test-support/posted";
import { signedInRequest } from "@/test-support/session";

import type { FLEinwilligungWithdrawalReport } from "@/core/generated/client/types";

const SENDER = "max@example.org";

const NOTHING: FLEinwilligungWithdrawalReport = {
  spieler: [],
  schiedsrichter: [],
  kontakt_seats: [],
  bewerbung_seats: [],
  registrierungen: [],
};

const held: { report: FLEinwilligungWithdrawalReport } = { report: NOTHING };

const backend = serveBackend(({ method, path, search, body }) => {
  if (method !== "POST" || path !== "/identity/withdrawal" || (body as { email?: string }).email !== SENDER) return undefined;
  return search.get("dry_run") === "true" ? held.report : NOTHING;
});
signedInRequest();

const { enterWithdrawal, readWithdrawal } = await import("./withdrawalActs");

function form(...ticked: readonly string[]): FormData {
  return posted({ email: SENDER, ...Object.fromEntries(ticked.map((name) => [name, "on"])) });
}

beforeEach(() => {
  held.report = NOTHING;
});

describe("the withdrawal's question", () => {
  // The harm: a row per kind lists choices with „und“, which „Fotos und Videos“ holds too, so the list reads ambiguously.
  it("sends every ticked box to the dry run as its choice, and asks over each choice with the kinds it ends on", async () => {
    held.report = { ...NOTHING, spieler: ["website_name", "website_media"], kontakt_seats: ["website_media", "whatsapp"] };

    const answer = await readWithdrawal(form("website_name", "website_media", "whatsapp"));

    expect(backend.sent.map(({ method, path, search, body }) => ({ method, path, search: search.toString(), body }))).toStrictEqual([
      {
        method: "POST",
        path: "/identity/withdrawal",
        search: "dry_run=true",
        body: { email: SENDER, choices: ["website_name", "website_media", "whatsapp"] },
      },
    ]);
    expect(answer).toStrictEqual({
      ok: true,
      value: {
        question: {
          subject: ADMIN_COPY.withdrawal.object,
          consequence: ADMIN_COPY.withdrawal.consequence,
          facts: [
            { label: ADMIN_COPY.einwilligung.choice.website_name, value: ADMIN_COPY.withdrawal.ended([COPY.shared.spieler]) },
            {
              label: ADMIN_COPY.einwilligung.choice.website_media,
              value: ADMIN_COPY.withdrawal.ended([COPY.shared.spieler, ADMIN_COPY.erasure.count.teamSeats]),
            },
            { label: ADMIN_COPY.einwilligung.choice.whatsapp, value: ADMIN_COPY.withdrawal.ended([ADMIN_COPY.erasure.count.teamSeats]) },
          ],
        },
        input: { email: SENDER, choices: ["website_name", "website_media", "whatsapp"] },
      },
    });
  });

  it("refuses a form with no box ticked before anything is read", async () => {
    expect(await readWithdrawal(form())).toStrictEqual({ ok: false, reason: SERVER_COPY.actAnswer.withdrawal.noneChosen });

    await backend.answered();
    expect(backend.sent).toStrictEqual([]);
  });

  // The harm: a question over nothing, whose press then records nothing and says it entered a withdrawal.
  it("refuses an address on which nothing ticked is granted", async () => {
    expect(await readWithdrawal(form("instagram_media"))).toStrictEqual({ ok: false, reason: SERVER_COPY.actAnswer.withdrawal.nothingGranted });
  });
});

describe("the withdrawal's entry", () => {
  it("posts the entry once, with no dry run, and answers done", async () => {
    expect(await enterWithdrawal({ email: SENDER, choices: ["website_name"] })).toStrictEqual({ ok: true, value: undefined });
    expect(backend.sent.map(({ method, path, search, body }) => ({ method, path, search: search.toString(), body }))).toStrictEqual([
      { method: "POST", path: "/identity/withdrawal", search: "", body: { email: SENDER, choices: ["website_name"] } },
    ]);
  });
});

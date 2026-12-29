import { describe, expect, it } from "vitest";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";

import type { FLOutboxStatus, FLSchiedsrichterSingleResponse } from "@/core/generated/client/types";
import type { ReactElement } from "react";
import type { SchiedsrichterEditor } from "./SchiedsrichterEditor";

const ID = "64b0000000000000000000a1";

const state = { read: null as unknown };

/** An entry asked on 1 November and not yet answered, its last confirmation mail sent without trouble. */
const unanswered = (delivery: FLOutboxStatus | null): FLSchiedsrichterSingleResponse => ({
  schiedsrichter: {
    id: ID,
    name: "mia@example.org",
    first_name: null,
    last_name: null,
    team_id: null,
    schein_expires_on: null,
    schein_seen_by: null,
    schein_seen_at: null,
    schein_state: "missing",
    default_payment: 20,
    kontakt: { email: "mia@example.org", phone: null },
    confirmation: { sent_at: "2026-11-01", deadline: "2026-11-15" },
    einwilligung: null,
    inactive_since: null,
    state: "valid",
    version: 2,
  },
  delivery,
  bookings: [],
  teams: [],
});

/** The same entry once its person confirmed through the link and the league saw their licence. */
const confirmed = (delivery: FLOutboxStatus | null): FLSchiedsrichterSingleResponse => {
  const read = unanswered(delivery);
  return {
    ...read,
    schiedsrichter: {
      ...read.schiedsrichter,
      name: "Mia Muster",
      first_name: "Mia",
      last_name: "Muster",
      schein_expires_on: "2027-06-30",
      schein_seen_by: "admin@example.org",
      schein_seen_at: "2026-11-04T10:00:00+00:00",
      schein_state: "valid",
      state: "confirmed",
      einwilligung: {
        confirmed_at: "2026-11-03",
        website_name: false,
        website_media: false,
        instagram_name: false,
        instagram_media: false,
      },
    },
  };
};

const sent: FLOutboxStatus = { state: "sent", delivery: null, undeliverable: false };
const barred: FLOutboxStatus = { state: "barred", delivery: null, undeliverable: true };

serveBackend(({ method, path }) => (method === "GET" && path === `/schiedsrichter/${ID}` ? state.read : undefined));
signedInRequest();

const { default: SchiedsrichterEditorPage } = await import("./page");

async function chipsFor(read: FLSchiedsrichterSingleResponse) {
  state.read = read;
  const editor = (await SchiedsrichterEditorPage({
    params: Promise.resolve({ schiedsrichter: ID }),
    searchParams: Promise.resolve({}),
  })) as ReactElement<Parameters<typeof SchiedsrichterEditor>[0]>;
  const { chip, flag } = editor.props;
  return { chip, flag };
}

/* The confirmation mail's trouble is the one sign on the referee's page that the league's mails to them go unheard: a
   chip dropped or put in the state's place leaves the administrator reading the entry as reached. */
describe("the chips after a referee's name", () => {
  it("set the state's chip, then the mail's trouble", async () => {
    expect(await chipsFor(unanswered(barred))).toStrictEqual({
      chip: { tone: "warn", label: COPY.shared.state.unconfirmed },
      flag: { tone: "danger", label: ADMIN_COPY.saison.addressBarred },
    });
  });

  it("set the state's chip alone where the mail met none", async () => {
    expect(await chipsFor(unanswered(sent))).toStrictEqual({
      chip: { tone: "warn", label: COPY.shared.state.unconfirmed },
      flag: undefined,
    });
    expect(await chipsFor(confirmed(null))).toStrictEqual({ chip: { tone: "success", label: COPY.shared.state.confirmed }, flag: undefined });
  });
});

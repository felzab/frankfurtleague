// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { serveBackend } from "@/test-support/backend";
import { underNext } from "@/test-support/nextContexts";
import { drawnOnServer } from "@/test-support/server";
import { signedInRequest } from "@/test-support/session";
import { SPIEL } from "@/test-support/spielFixtures";

import type { FLSpielerSaisonSelfResponse, FLSpielerSaisonSelfSpiel } from "@/core/generated/client/types";

const own = { read: null as FLSpielerSaisonSelfResponse | null };

const SAISON_2027 = { id: "2027", start_date: "2026-09-01", end_date: "2027-07-31" };

serveBackend(({ method, path }) => {
  if (method !== "GET") return undefined;
  if (path === "/spieler/self/saisons") return { saisons: [SAISON_2027] };
  if (path === "/saisons/frame") return { active_saison_id: "2027", saisons: [SAISON_2027] };
  if (path === "/spieler/self/saisons/2027") return own.read ?? undefined;
  return undefined;
});
signedInRequest({ email: "pia@example.org", records: { spieler: { spieler_id: "64b0000000000000000000ee" } } });
const { default: SpielerOverviewPage } = await import("./page");

const TO_COME: FLSpielerSaisonSelfSpiel = {
  ...SPIEL,
  ansetzung_confirmed: true,
  count_spieltage_in_phase: 3,
  date: "2027-03-13",
  spieltag_position: 1,
  starts: true,
  time: "18:00",
  version: 1,
};

async function landed(inactive_since: string | null) {
  own.read = {
    saison_id: "2027",
    kader: {
      inactive_since,
      is_nachnominiert: false,
      released_on: "2026-08-01",
      nummer: "9",
      position: "Angriff",
      rolle: null,
      saison_id: "2027",
      stufe: "Q2",
      team_id: "64b000000000000000000003",
      team_name: "Ahorn",
      tore: 2,
    },
    spiele: [TO_COME],
  };
  const page = await drawnOnServer(
    underNext(
      <SpielerOverviewPage
        params={Promise.resolve({ saison: "2027" })}
        searchParams={Promise.resolve({})}
      />,
      { pathname: "/area/spieler/2027" },
    ),
  );
  return page.textContent;
}

describe("a pupil's own season", () => {
  it("shows a deregistered pupil their exit after the club, and a pupil in the squad their place in the line-up", async () => {
    expect(await landed("2027-03-01")).toContain(COPY.kader.deregistered);

    const inKader = await landed(null);
    expect(inKader).not.toContain(COPY.kader.deregistered);
    expect(inKader).toContain(AREA_COPY.spieler.aufstellungPlace.starts);
  });
});

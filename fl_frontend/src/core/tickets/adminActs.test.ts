import { beforeEach, describe, expect, it, vi } from "vitest";

import { ADMIN_EMAIL, configDouble } from "@/test-support/authDoubles";
import { networkFailure, serveBackend, serveHost } from "@/test-support/backend";
import { afterTasks } from "@/test-support/nextRequest";
import { signedInRequest } from "@/test-support/session";

const SHOP = "https://tickets.example.org";
const AHORN = "64b0000000000000000000a1";

const SPIEL = {
  id: AHORN,
  saison_id: "2027",
  spiel_nr: 35,
  saison_phase: "gruppenphase",
  for_third_place: false,
  team1: "Ahorn",
  team2: "Linde",
  start: "2099-04-17T16:00:00Z",
  spielort: null,
  sonderereignis: null,
};

/** Every write that left the site, in order, the shop's with what it says of the match. */
const written: string[] = [];
let removal: "done" | "cut off" = "done";

serveBackend(({ method, path }) => {
  if (method === "GET") return path === "/spiele/announcements" ? { spiele: [SPIEL] } : undefined;
  written.push(`${method} ${path}`);
  return method === "DELETE" && removal === "cut off" ? networkFailure() : {};
});
serveHost(SHOP, ({ method, body }) => {
  if (method === "GET") return { events: [{ number: AHORN, state: "open", link: `${SHOP}/events/${AHORN}` }] };
  written.push(`shop cancelled=${String((body as { cancelled: boolean }).cancelled)}`);
  return {};
});
signedInRequest();
vi.doMock("@/core/config", () => configDouble({ RESTORE_HOLD: "off", STUBPUNCH_URL: SHOP }, { stubpunchKey: () => "fabricated-website-key" }));

const { deleteSpielplan, drawSpielplan } = await import("@/app/admin/(editor)/saisons/[saison]/settings/saisonActs");
const { runTicketPass } = await import("./announce");

const behindTheResponse = async () => {
  for (const task of afterTasks.splice(0)) await task();
};

beforeEach(() => {
  written.length = 0;
  removal = "done";
});

/* The harm of each: the site goes on without a fault, and the shop sells what it was never told is off. */
describe("an administrator's act", () => {
  it("tells the shop behind its save", async () => {
    await drawSpielplan({ saison_id: "2027" });
    await behindTheResponse();
    expect(written.at(-1)).toBe("shop cancelled=false");
  });

  it("cancels the matches in the shop before the Spielplan is removed", async () => {
    await deleteSpielplan({ saison_id: "2027", holder: ADMIN_EMAIL });
    expect(written).toStrictEqual(["shop cancelled=true", "DELETE /saisons/2027/spielplan"]);
  });

  it("sells nothing again before the hourly pass where the removal's answer is cut off", async () => {
    removal = "cut off";
    await deleteSpielplan({ saison_id: "2027", holder: ADMIN_EMAIL });
    await behindTheResponse();
    expect(written).toStrictEqual(["shop cancelled=true", "DELETE /saisons/2027/spielplan"]);

    await runTicketPass();
    expect(written.at(-1)).toBe("shop cancelled=false");
  });
});

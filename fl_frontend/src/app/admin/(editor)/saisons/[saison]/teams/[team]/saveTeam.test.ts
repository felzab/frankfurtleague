import { beforeEach, describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";

const TEAM_ID = "64b000000000000000000002";
const SAISON = "2027";

const ENDPOINT = `/teams/${TEAM_ID}/saisons/${SAISON}`;

/** The club read again at a count newer than the editor's: someone saved since. */
const STORED = {
  team: {
    name: "Goethe",
    shorthand: "GOE",
    full_name: "Goethe-Gymnasium",
    schulform: "gymnasium",
    website_url: "https://goethe.example",
    description: "Im Westend",
    address: { street: "Friedrichstraße", house_number: "1", postcode: "60323", district: "Westend", city: "Frankfurt" },
  },
  membership: { gruppe: "A", trikot_farbe: "rot" },
};

const EDITOR_VERSION = 8;

const backend = serveBackend(({ method, path }) => {
  if (path !== ENDPOINT) return undefined;
  if (method === "GET") return STORED;
  if (method === "PATCH") return { version: 11 };
  return undefined;
});
signedInRequest();

const { saveTeam } = await import("./saveTeam");

const written = () => backend.sent.filter(({ method }) => method === "PATCH").map(({ body }) => body);

describe("a club's save", () => {
  // The write replaces both documents whole, so a field sent as anything but stored erases a club's address under
  // „Gespeichert“, and the stored count in the editor's place would write over someone else's save.
  it("sends what it changes with the rest as stored, on the count the editor read", async () => {
    const answer = await saveTeam({ id: TEAM_ID, saison_id: SAISON, version: EDITOR_VERSION, changes: { name: "Goethe 2" } });

    expect(backend.sent.map(({ method, path }) => `${method} ${path}`)).toStrictEqual([`GET ${ENDPOINT}`, `PATCH ${ENDPOINT}`]);
    expect(written()).toStrictEqual([
      {
        name: "Goethe 2",
        shorthand: "GOE",
        full_name: "Goethe-Gymnasium",
        description: "Im Westend",
        schulform: "gymnasium",
        website_url: "https://goethe.example",
        address: { street: "Friedrichstraße", house_number: "1", postcode: "60323", district: "Westend", city: "Frankfurt" },
        gruppe: "A",
        trikot_farbe: "rot",
        version: EDITOR_VERSION,
      },
    ]);
    expect(answer).toStrictEqual({ ok: true, value: 11 });
  });

  // An emptied select or box is a value the person chose to clear, never one left alone.
  it("clears what the editor emptied", async () => {
    await saveTeam({ id: TEAM_ID, saison_id: SAISON, version: EDITOR_VERSION, changes: { schulform: "", website_url: "", trikot_farbe: "" } });

    expect(written()).toMatchObject([{ schulform: null, website_url: null, trikot_farbe: null, gruppe: "A", name: "Goethe" }]);
  });

  describe("of a club holding no row of the season", () => {
    beforeEach(() =>
      backend.answerWith(({ method, path }) => {
        if (path !== ENDPOINT) return undefined;
        return method === "GET" ? { ...STORED, membership: null } : { version: 9 };
      }),
    );

    it("sends the club's own fields, its group and colour null", async () => {
      const answer = await saveTeam({ id: TEAM_ID, saison_id: SAISON, version: EDITOR_VERSION, changes: { name: "Goethe 2" } });

      expect(written()).toMatchObject([{ name: "Goethe 2", shorthand: "GOE", gruppe: null, trikot_farbe: null, version: EDITOR_VERSION }]);
      expect(answer).toStrictEqual({ ok: true, value: 9 });
    });

    // The backend drops both without a word where no row stands, so a save after a replacement took the row would read „Gespeichert“.
    it.each([{ gruppe: "B" }, { trikot_farbe: "blau" }])("sends nothing for %o, answering it as a stale page", async (changes) => {
      const answer = await saveTeam({ id: TEAM_ID, saison_id: SAISON, version: EDITOR_VERSION, changes });

      expect(written()).toStrictEqual([]);
      expect(answer).toStrictEqual({ ok: false, reason: COPY.shared.failure.stale });
    });
  });
});

import { describe, expect, it } from "vitest";

import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";

const backend = serveBackend(() => ({ saison: { id: "2627" } }));
// An administrator's session: every admin-tier read resolves its actor from it before it is sent
// (`fl_frontend/src/shared/utils/adminRead.ts :: runAdminRead`).
signedInRequest();

const { getAdminSaison, getAdminSaisons } = await import("./queries");
const { internalApiKeyAdmin } = await import("@/core/config");

/** The key tier a request went out on, read off its key: the run's secret files give each tier a key of its own. */
const tierOf = (authorization: string | null): string =>
  authorization === `Bearer ${internalApiKeyAdmin()}` ? "admin" : String(authorization);

describe("the admin season list's read", () => {
  /* Kept past one request, the list would serve every administrator the first request's seasons, `next_saison_id`
     and create refusal until the server restarts, and no journey creates a season to notice. */
  it("is read on the admin tier every time", async () => {
    await getAdminSaisons();
    await getAdminSaisons();

    expect(backend.sent.map(({ path, headers }) => [path, tierOf(headers.get("authorization"))])).toStrictEqual([
      ["/saisons", "admin"],
      ["/saisons", "admin"],
    ]);
  });
});

describe("the season editor's read", () => {
  /* Cached, the read would key on the season id alone: every administrator would share one slot, and a version from
     before another administrator's save would refuse every save as stale. */
  it("is read on the admin tier every time", async () => {
    await getAdminSaison("2627");
    await getAdminSaison("2627");

    expect(backend.sent.map(({ path, headers }) => [path, tierOf(headers.get("authorization"))])).toStrictEqual([
      ["/saisons/2627", "admin"],
      ["/saisons/2627", "admin"],
    ]);
  });
});

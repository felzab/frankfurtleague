import { expect, it } from "vitest";

import { serveBackend } from "@/test-support/backend";
import { doubleNextRequest } from "@/test-support/nextRequest";

const ID = "6890a1b2c3d4e5f607510000";
const ETAG = `"${ID}"`;

doubleNextRequest();
serveBackend(({ method, path, headers }) =>
  method === "GET" && path === `/photos/${ID}` && headers.get("If-None-Match") === ETAG
    ? new Response(null, { status: 304, headers: { ETag: ETAG } })
    : undefined,
);
const { GET } = await import("./route");

// The harm: a longer lifetime goes on showing a removed photo of a pupil, and a refused 304 fails every second visit.
it("has the browser ask again before each use and passes the 304 on", async () => {
  const request = new Request(`http://localhost/photos/${ID}`, { headers: { "If-None-Match": ETAG } });

  const response = await GET(request, { params: Promise.resolve({ id: ID }) });

  expect([response.status, response.headers.get("Cache-Control")]).toStrictEqual([304, "private, no-cache"]);
});

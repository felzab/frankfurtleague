import { expect, it } from "vitest";

import { serveBackend } from "@/test-support/backend";
import { doubleNextRequest } from "@/test-support/nextRequest";

const ID = "6890a1b2c3d4e5f607510000";
const ETAG = `"${ID}"`;
const LIFETIME = "private, max-age=86400";

doubleNextRequest();
serveBackend(({ method, path, headers }) =>
  method === "GET" && path === `/photos/${ID}` && headers.get("If-None-Match") === ETAG
    ? new Response(null, { status: 304, headers: { ETag: ETAG, "Cache-Control": LIFETIME } })
    : undefined,
);
const { GET } = await import("./route");

// The harm: a refused 304 fails every second visit, and a lifetime dropped has every list ask for each logo afresh.
it("passes the 304 on with the lifetime the backend gives the picture", async () => {
  const request = new Request(`http://localhost/photos/${ID}`, { headers: { "If-None-Match": ETAG } });

  const response = await GET(request, { params: Promise.resolve({ id: ID }) });

  expect([response.status, response.headers.get("Cache-Control")]).toStrictEqual([304, LIFETIME]);
});

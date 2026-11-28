import { describe, expect, it } from "vitest";

import { documentsWrittenByAsync } from "@/test-support/stdoutCapture";

const { POST } = await import("./route");
const { NextRequest } = await import("next/server");

const TRACE = "a".repeat(32);

/** Every line the route writes for one post, each without its `timestamp`, and the route's answer. */
async function posted(contentType: string, body: string): Promise<{ status: number; lines: Record<string, unknown>[] }> {
  let status = 0;
  const written = await documentsWrittenByAsync(async () => {
    const request = new NextRequest("http://localhost/api/csp-report", {
      method: "POST",
      headers: { "content-type": contentType, traceparent: `00-${TRACE}-${"b".repeat(16)}-01` },
      body,
    });
    status = (await POST(request)).status;
  });
  return { status, lines: written.map(({ timestamp: _timestamp, ...line }) => line) };
}

const IMAGE_LINE = {
  level: "INFO",
  service: "fl_frontend",
  trace_id: TRACE,
  message: "csp.violation_reported",
  route: "/spiele",
  directive: "img-src",
  blocked: "https://images.example.com",
};

// A report carries every address with its query, which the line must leave out, and the browsers send three shapes.
describe("POST /api/csp-report", () => {
  // The source tells the site's own violation from one an extension's script caused, which the browser sends as a scheme.
  it("writes one line per distinct violation of a Reporting API batch, with the path and the origins alone", async () => {
    const image = {
      type: "csp-violation",
      url: "http://localhost/spiele?suche=hidden",
      user_agent: "probe",
      body: {
        documentURL: "http://localhost/spiele?suche=hidden",
        referrer: "http://localhost/?from=hidden",
        blockedURL: "https://images.example.com/team.png?key=hidden",
        sourceFile: "http://localhost/_next/static/chunks/page.js?v=hidden",
        effectiveDirective: "img-src",
        sample: "hidden",
      },
    };
    const extensionImage = { type: "csp-violation", body: { ...image.body, sourceFile: "chrome-extension" } };
    const handler = {
      type: "csp-violation",
      body: { documentURL: "http://localhost/spiele", blockedURL: "inline", effectiveDirective: "script-src-attr" },
    };

    const { status, lines } = await posted("application/reports+json", JSON.stringify([image, handler, image, extensionImage]));

    expect(status).toBe(204);
    expect(lines).toStrictEqual([
      { ...IMAGE_LINE, source: "http://localhost", count: 2 },
      { ...IMAGE_LINE, directive: "script-src-attr", blocked: "inline", count: 1 },
      { ...IMAGE_LINE, source: "chrome-extension", count: 1 },
    ]);
  });

  // Older Firefox and Safari post this shape alone, so a route reading only batches would drop their week.
  it("writes the same line for a legacy report", async () => {
    const report = {
      "csp-report": {
        "document-uri": "http://localhost/spiele?suche=hidden",
        "blocked-uri": "https://images.example.com/team.png?key=hidden",
        "source-file": "http://localhost/_next/static/chunks/page.js?v=hidden",
        "effective-directive": "img-src",
        "original-policy": "img-src 'self'",
      },
    };

    const { status, lines } = await posted("application/csp-report", JSON.stringify(report));

    expect(status).toBe(204);
    expect(lines).toStrictEqual([{ ...IMAGE_LINE, source: "http://localhost", count: 1 }]);
  });

  // WebKit posts each violation as one bare Reporting API object under the legacy media type, so a route reading only
  // arrays and wrappers would drop every Safari visitor's week. The body has the keys WebKit 27.2 sent.
  it("writes the same line for a lone Reporting API report", async () => {
    const report = {
      type: "csp-violation",
      url: "http://localhost:3000/",
      body: {
        documentURL: "http://localhost:3000/spiele?suche=hidden",
        disposition: "report",
        referrer: "",
        effectiveDirective: "img-src",
        blockedURL: "https://images.example.com:443/team.png?key=hidden",
        originalPolicy: "img-src 'self'; report-uri /api/csp-report; report-to csp",
        statusCode: 200,
        sample: "",
      },
    };

    const { status, lines } = await posted("application/csp-report", JSON.stringify(report));

    expect(status).toBe(204);
    expect(lines).toStrictEqual([{ ...IMAGE_LINE, count: 1 }]);
  });

  // A host of any length parses, so without the cut a stranger's origin is written as long as the edge's body allows.
  it("cuts a blocked origin to 300 characters", async () => {
    const report = {
      type: "csp-violation",
      body: { documentURL: "http://localhost/spiele", blockedURL: `https://${"a".repeat(1000)}.example.com/x`, effectiveDirective: "img-src" },
    };

    const { lines } = await posted("application/reports+json", JSON.stringify([report]));

    expect(lines).toStrictEqual([{ ...IMAGE_LINE, blocked: `https://${"a".repeat(292)}`, count: 1 }]);
  });

  // A forged batch of distinct violations would otherwise write a line for each, and a directive raised only past the
  // tenth would read as never violated if the closing line did not name it. A name outside CSP's grammar, of characters
  // several bytes each, would let ninety of them push that line past Docker's 16 KiB split.
  it("writes ten distinct violations of a post and one line counting the reports left and naming their directives", async () => {
    const onPage = (page: number, effectiveDirective = "script-src-attr") => ({
      type: "csp-violation",
      body: { documentURL: `http://localhost/seite-${page}`, blockedURL: "inline", effectiveDirective },
    });
    const batch = [
      ...Array.from({ length: 12 }, (_, page) => onPage(page)),
      onPage(11),
      onPage(0, "style-src-attr"),
      onPage(1, "あ".repeat(64)),
      onPage(2, "img-src\u0001"),
    ];

    const { lines } = await posted("application/reports+json", JSON.stringify(batch));

    expect(lines.slice(0, -1).map(({ message, route, count }) => [message, route, count])).toStrictEqual(
      Array.from({ length: 10 }, (_, page) => ["csp.violation_reported", `/seite-${page}`, 1]),
    );
    expect(lines.at(-1)).toStrictEqual({
      level: "INFO",
      service: "fl_frontend",
      trace_id: TRACE,
      message: "csp.violations_unlisted",
      count: 6,
      directives: ["script-src-attr", "style-src-attr", "(malformed)"],
    });
  });

  // The older spelling names the directive with its source list, and an address that is not http(s) keeps its scheme
  // alone, as a `data:` one carries the image itself.
  it("writes the directive's name and a scheme alone for an older legacy report", async () => {
    const report = {
      "csp-report": {
        "document-uri": "http://localhost/spiele",
        "blocked-uri": "data:image/png;base64,AAAA",
        "violated-directive": "img-src 'self'",
      },
    };

    const { lines } = await posted("application/csp-report", JSON.stringify(report));

    expect(lines).toStrictEqual([{ ...IMAGE_LINE, blocked: "data", count: 1 }]);
  });

  // A shape the browsers changed would otherwise read as a week with no violation, and a body that throws would be
  // answered 500, which has the browser send it again.
  it.each([
    { body: JSON.stringify({ report: "hidden" }), shape: "object" },
    { body: "not json", shape: "not-json" },
  ])("writes a warning naming the shape $shape alone for a body it cannot read", async ({ body, shape }) => {
    const { status, lines } = await posted("application/reports+json", body);

    expect(status).toBe(204);
    expect(lines).toStrictEqual([{ level: "WARNING", service: "fl_frontend", trace_id: TRACE, message: "csp.report_unreadable", shape }]);
  });
});

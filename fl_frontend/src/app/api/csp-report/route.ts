import { NextResponse } from "next/server";

import { z } from "zod";

import { logger } from "@/core/logging";
import { readTraceparent, TRACEPARENT_HEADER } from "@/core/trace";
import { CLIENT_ERROR_MAX } from "@/shared/utils/clientError";

import type { NextRequest } from "next/server";

// Chromium queues at most this many reports for one upload, so a longer batch is no browser's.
const BATCH_MAX = 100;
// Every directive and keyword CSP names is shorter, so a longer one is cut rather than written whole.
const WORD_MAX = 64;
// CSP3's `directive-name`, ASCII alone. A name outside it is no browser's, and its characters could take up to six
// bytes each in a line, so ninety of them would push the closing line past Docker's 16 KiB split.
const DIRECTIVE_NAME = /^[A-Za-z0-9-]+$/;
// What a directive outside that grammar is written as, itself outside it so no browser's directive reads the same.
const NOT_A_DIRECTIVE = "(malformed)";
// The distinct violations one post writes a line each: a page raises a few, and a forged batch of a hundred distinct
// ones would write a hundred lines a post. The rest are one closing line's count and directives.
const LINES_MAX = 10;

// The fields each shape keeps; zod drops every other key, the referrer, the sample and the policy among them.
const ReportingApiBatchSchema = z
  .array(
    z.object({
      type: z.literal("csp-violation"),
      body: z.object({
        documentURL: z.string().refine((value) => URL.canParse(value)),
        blockedURL: z.string().nullish(),
        // The script or sheet that caused it, which tells a browser extension's `inline` or `data` from the site's.
        sourceFile: z.string().nullish(),
        effectiveDirective: z.string(),
      }),
    }),
  )
  .max(BATCH_MAX);

// The `report-uri` engines' one report per post, older Firefox and Safari among them.
const LegacyReportSchema = z.object({
  "csp-report": z
    .object({
      "document-uri": z.string().refine((value) => URL.canParse(value)),
      "blocked-uri": z.string().nullish(),
      "source-file": z.string().nullish(),
      "effective-directive": z.string().optional(),
      "violated-directive": z.string().optional(),
    })
    .refine((report) => report["effective-directive"] !== undefined || report["violated-directive"] !== undefined),
});

type Violation = { route: string; directive: string; blocked: string | undefined; source: string | undefined };

/** The document's path without its query, which can carry what a visitor typed. */
function routeOf(documentUrl: string): string {
  return new URL(documentUrl).pathname.slice(0, CLIENT_ERROR_MAX.path);
}

/** An http(s) address's origin, its path and query left out; otherwise the keyword or scheme the browser sent. */
function addressOf(sent: string | null | undefined): string | undefined {
  if (sent === null || sent === undefined) return undefined;
  if (!URL.canParse(sent)) return sent.slice(0, WORD_MAX);
  const { protocol, origin } = new URL(sent);
  // The scheme without its colon, as CSP strips every address that is not http(s) to its scheme. A real origin is
  // under 300 characters, so a longer one is cut rather than written whole into a line Docker splits past 16 KiB.
  return protocol === "http:" || protocol === "https:" ? origin.slice(0, CLIENT_ERROR_MAX.path) : protocol.slice(0, -1).slice(0, WORD_MAX);
}

/** The directive's name, cut to `WORD_MAX`, or the one keyword for a name outside CSP's grammar. */
function directiveOf(sent: string): string {
  return DIRECTIVE_NAME.test(sent) ? sent.slice(0, WORD_MAX) : NOT_A_DIRECTIVE;
}

/** Each violation the body reports, by its structure rather than its media type, which `request.json()` ignores. */
function violationsOf(body: unknown): Violation[] | undefined {
  // WebKit posts each report as one bare object rather than a batch, so a lone object is read as a batch of one.
  const batch = ReportingApiBatchSchema.safeParse(Array.isArray(body) ? body : [body]);
  if (batch.success) {
    return batch.data.map(({ body: report }) => ({
      route: routeOf(report.documentURL),
      directive: directiveOf(report.effectiveDirective),
      blocked: addressOf(report.blockedURL),
      source: addressOf(report.sourceFile),
    }));
  }
  const legacy = LegacyReportSchema.safeParse(body);
  if (legacy.success) {
    const report = legacy.data["csp-report"];
    // A `violated-directive` alone is the older spelling, its first token the directive's name.
    const directive = report["effective-directive"] ?? report["violated-directive"]?.split(" ")[0] ?? "";
    return [
      {
        route: routeOf(report["document-uri"]),
        directive: directiveOf(directive),
        blocked: addressOf(report["blocked-uri"]),
        source: addressOf(report["source-file"]),
      },
    ];
  }
  return undefined;
}

/** What the body was, named without any of its content. */
function shapeOf(body: unknown): string {
  if (Array.isArray(body)) return "reports";
  if (body === null) return "null";
  if (typeof body === "object") return "csp-report" in body ? "csp-report" : "object";
  return typeof body;
}

const NOT_JSON = Symbol("not JSON");

/**
 * Public: the browser posts each violation of the trial policy here, and the edge meters it per network and bounds its
 * body. Every body is answered 204, since any other answer has the browser send the same batch again.
 */
export async function POST(request: NextRequest) {
  // No `sec-fetch-site` check: nobody has seen what each engine sends on a report, a wrong guess would drop every
  // report unseen, and a forged post costs at most `LINES_MAX` lines and a closing one in a log no alert reads, at
  // the rate the edge's zone allows.
  const trace_id = readTraceparent(request.headers.get(TRACEPARENT_HEADER));

  const body: unknown = await request.json().catch(() => NOT_JSON);
  const violations = body === NOT_JSON ? undefined : violationsOf(body);
  if (violations === undefined) {
    // A body the schema no longer reads must show, or the trial's week reads as no violations at all.
    logger.warn("csp.report_unreadable", { trace_id, shape: body === NOT_JSON ? "not-json" : shapeOf(body) });
    return new NextResponse(null, { status: 204 });
  }

  // A batch is mostly repeats, so each distinct violation is one line with its count.
  const counted = new Map<string, Violation & { count: number }>();
  for (const violation of violations) {
    const key = JSON.stringify([violation.route, violation.directive, violation.blocked, violation.source]);
    const seen = counted.get(key);
    if (seen === undefined) counted.set(key, { ...violation, count: 1 });
    else seen.count += 1;
  }
  const distinct = [...counted.values()];
  for (const { route, directive, blocked, source, count } of distinct.slice(0, LINES_MAX)) {
    logger.info("csp.violation_reported", { trace_id, route, directive, blocked, source, count });
  }
  const left = distinct.slice(LINES_MAX);
  // The trial judges each directive, so the ones left out are named: one seen only past the tenth line would otherwise
  // read as never violated. Each is already at most `WORD_MAX` ASCII characters, and a batch leaves at most ninety.
  const directives = [...new Set(left.map(({ directive }) => directive))];
  const unlisted = left.reduce((sum, { count }) => sum + count, 0);
  if (unlisted > 0) logger.info("csp.violations_unlisted", { trace_id, count: unlisted, directives });

  return new NextResponse(null, { status: 204 });
}

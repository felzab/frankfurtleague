import { SITE_URL } from "@/core/brand";
import { addressOf, ROUTES } from "@/core/routes";

import type { RouteEntry } from "@/core/routes";
import type { MetadataRoute } from "next";

/** The first segment of a row's address, which every address the row builds shares. */
function firstSegment(row: RouteEntry): string {
  return `/${addressOf(row, "_").split("/")[1] ?? ""}`;
}

export default function robots(): MetadataRoute.Robots {
  const rows: readonly RouteEntry[] = Object.values(ROUTES);
  // Each segment stands unslashed, a prefix over the whole segment, so a new page under one takes no rule of its own.
  const disallowed = new Set(rows.filter((row) => row.crawl === "disallow").map(firstSegment));

  // `/api/` serves handlers rather than pages, so no row names it.
  return {
    sitemap: `${SITE_URL}/sitemap.xml`,
    // The AI-training opt-out is Cloudflare's managed robots.txt, an edge setting that puts its list before this file.
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", ...disallowed] }],
  };
}

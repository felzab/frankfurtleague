import { SITE_LOCALE } from "@/core/brand";
import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";

import { SHARE_IMAGE } from "./shareImage";

import type { Copy, Words } from "@/core/copy";
import type { RouteEntry } from "@/core/routes";
import type { Metadata } from "next";

/** Open Graph spells the locale with an underscore, `de_DE`. */
export const SITE_OPEN_GRAPH = { siteName: COPY.brand.name, locale: SITE_LOCALE.replace("-", "_"), type: "website" } as const;

/** A row whose address takes no segment, so its one address is read off the row. */
type FixedRow = RouteEntry & { readonly path: () => `/${string}` };

type PageWords = { readonly title?: Words; readonly description?: Copy };

/**
 * The address is the og:url, which Meta's scraper takes as the shared object's identity, and the canonical only on a
 * page search engines list, as a canonical names an address to list.
 */
export function pageMetadata(row: FixedRow & { readonly title: Copy }, words?: { readonly description?: Copy }): Metadata;
export function pageMetadata(row: FixedRow, words: { readonly title: Words; readonly description?: Copy }): Metadata;
export function pageMetadata(row: RouteEntry & { readonly title: Copy }, path: string, words?: { readonly description?: Copy }): Metadata;
export function pageMetadata(row: RouteEntry, path: string, words: { readonly title: Words; readonly description?: Copy }): Metadata;
export function pageMetadata(row: RouteEntry, pathOrWords: string | PageWords = {}, given: PageWords = {}): Metadata {
  // The overloads hand no address for a fixed row alone, whose `path` takes no segment.
  const [path, words] = typeof pathOrWords === "string" ? [pathOrWords, given] : [(row.path as FixedRow["path"])(), pathOrWords];
  return {
    title: words.title === undefined ? (typeof row.title === "string" ? row.title : undefined) : textOf(words.title),
    description: words.description,
    // Next replaces the parent's whole `openGraph` once a page declares one, so the image is spread here too.
    openGraph: { ...SITE_OPEN_GRAPH, ...SHARE_IMAGE, url: path },
    ...(row.crawl === "index" ? { alternates: { canonical: path } } : { robots: { index: false, follow: false } }),
  };
}

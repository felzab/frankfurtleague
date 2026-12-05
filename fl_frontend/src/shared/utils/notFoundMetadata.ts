import { unstable_rethrow } from "next/navigation";

import { SERVER_COPY } from "@/core/serverCopy";

import type { Metadata } from "next";

/** A field a layout sets is reset to `null`, never left out, where the layout's canonical would claim the 404's address. */
export const NOT_FOUND_METADATA: Metadata = {
  title: SERVER_COPY.notFound,
  description: null,
  alternates: null,
  openGraph: null,
  twitter: null,
};

/**
 * `found` answers `null` for a miss rather than throwing `notFound()`, which from `generateMetadata` leaves the tab the
 * layout's title, a nested not-found boundary's `metadata` naming none.
 */
export async function metadataFor<Found>(
  found: Promise<Found | null>,
  metadataOf: (record: Found) => Promise<Metadata> | Metadata,
): Promise<Metadata> {
  let record: Found | null;
  try {
    record = await found;
  } catch (error) {
    unstable_rethrow(error);
    return { robots: { index: false } };
  }
  return record === null ? NOT_FOUND_METADATA : metadataOf(record);
}

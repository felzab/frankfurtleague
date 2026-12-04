import { SERVER_COPY } from "@/core/serverCopy";
import { ClassicStatusPage, TO_HOME } from "@/kit/StatusCard";
import { NOT_FOUND_METADATA } from "@/shared/utils/notFoundMetadata";

import type { Metadata } from "next";

// Honoured on this root file alone: a nested boundary's `metadata` names no tab after a page's `generateMetadata`
// throws, and a React `<title>` in one outlives a client navigation away from the 404.
export const metadata: Metadata = NOT_FOUND_METADATA;

/** Bare, since Next hands this element to every layout's boundary, so whatever it draws travels in every page's payload. */
export default function NotfoundPage() {
  return (
    <ClassicStatusPage
      tone="info"
      title={SERVER_COPY.notFound}
      next={TO_HOME}
    />
  );
}

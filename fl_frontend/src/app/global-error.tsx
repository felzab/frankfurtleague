"use client";

// The root layout's stylesheet, which this page needs of its own: it stands in place of that layout.
import "./globals.css";

import { usePathname } from "next/navigation";

import { SITE_LOCALE } from "@/core/brand";
import { COPY } from "@/core/copy/shared";
import { ClassicStatusPage, TO_HOME } from "@/kit/StatusCard";
import { useReportClientCrash } from "@/shared/hooks/useReportClientCrash";

/** React's `<title>`, since Next reads no `metadata` from this file, worded as the root layout's template words a page's. */
const TAB_TITLE = `${COPY.shared.failure.unexpected} | ${COPY.brand.name}`;

/**
 * Next draws this in place of the root layout but inside the router's providers, so it writes its own document and
 * reads the pathname as the root boundary does.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useReportClientCrash(error);
  const atHome = usePathname() === TO_HOME.href;
  return (
    <html lang={SITE_LOCALE}>
      {/* The root layout's body, so the card stands where the root boundary's does. */}
      <body className="flex min-h-dvh w-full flex-col bg-bg font-primary text-fg antialiased">
        <title>{TAB_TITLE}</title>
        <ClassicStatusPage
          tone="danger"
          title={COPY.shared.failure.unexpected}
          next={{ retry }}
          quiet={atHome ? undefined : TO_HOME}
        />
      </body>
    </html>
  );
}

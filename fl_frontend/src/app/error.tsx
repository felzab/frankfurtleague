"use client";

import { usePathname } from "next/navigation";

import { COPY } from "@/core/copy/shared";
import { ClassicStatusPage, TO_HOME } from "@/kit/StatusCard";
import { useReportClientCrash } from "@/shared/hooks/useReportClientCrash";

/**
 * No frame, since what failed can be a frame itself, and no way to the start page on the start page, since Next clears
 * a boundary only when the pathname changes.
 */
export default function ErrorBoundary({ error, retry }: { error: unknown; retry: () => void }) {
  useReportClientCrash(error);
  const atHome = usePathname() === TO_HOME.href;
  return (
    <ClassicStatusPage
      tone="danger"
      title={COPY.shared.failure.unexpected}
      next={{ retry }}
      quiet={atHome ? undefined : TO_HOME}
    />
  );
}

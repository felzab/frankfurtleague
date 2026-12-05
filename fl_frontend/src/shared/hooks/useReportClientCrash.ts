"use client";

import { useEffect } from "react";

import { postClientError } from "@/shared/utils/clientError";

export function useReportClientCrash(thrown: unknown): void {
  // Keyed on the value as thrown, since an `Error` built from a thrown non-Error is new on every render and the retry
  // press re-renders the boundary.
  useEffect(() => {
    const error: Error & { digest?: string } = thrown instanceof Error ? thrown : new Error(String(thrown));
    // The server's instrumentation already logged an error carrying a digest.
    if (error.digest) return;

    postClientError(error.message, typeof error.stack === "string" ? error.stack : undefined);
  }, [thrown]);
}

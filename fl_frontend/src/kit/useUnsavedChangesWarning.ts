"use client";

import { useEffect } from "react";

/**
 * The browser's own question before a reload or a closed tab, while something unsaved stands, since `beforeunload`
 * fires for a real unload alone, never for a client-side navigation.
 */
export function useUnsavedChangesWarning(isDirty: boolean) {
  useEffect(() => {
    if (!isDirty) return undefined;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [isDirty]);
}

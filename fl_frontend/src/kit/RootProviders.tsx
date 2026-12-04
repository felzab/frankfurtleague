// Mounted from a client component because `I18nProvider` creates its context at module scope, which
// the RSC runtime refuses and the root layout is.
"use client";

import { ThemeProvider } from "next-themes";
import { I18nProvider } from "react-aria-components/I18nProvider";

import { SITE_LOCALE } from "@/core/brand";

import type { ReactNode } from "react";

export function RootProviders({ children }: { children: ReactNode }) {
  return (
    // Unpinned, react-aria formats "en-US" under SSR and the browser's locale after hydration, so a date field
    // reorders its segments mid-session.
    <I18nProvider locale={SITE_LOCALE}>
      {/* Without `disableTransitionOnChange` every `transition-colors` element eases its own colour as the theme flips. */}
      {/* `system` spelled out, since next-themes has changed that default before and the site follows the visitor's. */}
      {/* `enableColorScheme` spelled out too: its inline `color-scheme`, which no stylesheet declares, alone has the
          browser draw its own parts, a scrollbar or a field's controls, for the theme. */}
      <ThemeProvider
        enableSystem={true}
        enableColorScheme={true}
        defaultTheme="system"
        disableTransitionOnChange>
        {children}
      </ThemeProvider>
    </I18nProvider>
  );
}

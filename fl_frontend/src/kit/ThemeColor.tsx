"use client";

import { useTheme } from "next-themes";
import { useIsSSR } from "react-aria/SSRProvider";

import { THEME_COLOR } from "@/core/themeColor";

/**
 * The browser bar in the chosen theme, from metas the root layout keeps mounted rather than its `viewport`, since Next
 * remounts the route's head on every client navigation, which would put each scheme's own colour back.
 */
export function ThemeColor() {
  const { theme } = useTheme();
  // The hydrating render gives each scheme its own colour, as the server's markup does, since a hoisted meta that
  // differs is added beside the server's, which stays first and wins.
  const isSSR = useIsSSR();
  const chosen = !isSSR && (theme === "light" || theme === "dark") ? theme : undefined;
  return (["light", "dark"] as const).map((scheme) => (
    <meta
      key={scheme}
      name="theme-color"
      media={`(prefers-color-scheme: ${scheme})`}
      content={THEME_COLOR[chosen ?? scheme]}
    />
  ));
}

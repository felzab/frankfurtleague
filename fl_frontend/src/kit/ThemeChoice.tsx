"use client";

import { useTheme } from "next-themes";
import { useIsSSR } from "react-aria/SSRProvider";

import { COPY } from "@/core/copy/shared";

import { GlyphChoices } from "./GlyphChoices";
import { tv } from "./tv";

import type { GlyphChoice } from "./GlyphChoices";

/** The themes by the ids next-themes stores. */
const THEMES: readonly GlyphChoice[] = [
  { id: "dark", glyph: "dark", label: COPY.template.theme.dark },
  { id: "light", glyph: "light", label: COPY.template.theme.light },
  { id: "system", glyph: "system", label: COPY.template.theme.system },
];

export function ThemeChoice() {
  const { theme, setTheme } = useTheme();
  // The server cannot read the stored theme, and React does not repair a hydrating render that marks it, so the
  // hydrating render marks none, as the server's markup does, and the next marks the stored theme.
  const isSSR = useIsSSR();
  return (
    <GlyphChoices
      label={COPY.template.theme.label}
      choices={THEMES}
      value={isSSR ? null : (theme ?? null)}
      onChange={setTheme}
    />
  );
}

// Each place writes the row in its neighbours' words: the rail's foot as its „Konto“, the phone's sheet as its entries,
// and the classic footer as the © line beside it.
const row = tv({
  slots: {
    root: "flex items-center justify-between gap-3",
    label: "",
  },
  variants: {
    place: {
      // Collapsed, the rail is too narrow for the three glyphs: the row fades and leaves the focus order and the
      // accessibility tree, keeping its height, so nothing in the foot moves as the rail's width changes.
      rail: {
        root: "overflow-hidden px-3 text-sm whitespace-nowrap transition-[opacity,visibility] duration-(--motion-in) group-data-collapsed:invisible group-data-collapsed:opacity-0",
        label: "font-medium text-fg",
      },
      sheet: { root: "border-t border-border px-3 pt-3 text-base", label: "font-medium text-fg" },
      footer: { root: "flex-wrap text-xs", label: "text-fg-muted" },
    },
  },
});

/** The theme for a visitor the frame draws signed out, as the account menu's foot sets it for a person signed in. */
export function ThemeRow({ place }: { place: "rail" | "sheet" | "footer" }) {
  const slots = row({ place });
  return (
    <div className={slots.root()}>
      <span className={slots.label()}>{COPY.template.theme.label}</span>
      <ThemeChoice />
    </div>
  );
}

"use client";

import { ToggleButton } from "react-aria-components/ToggleButton";
import { ToggleButtonGroup } from "react-aria-components/ToggleButtonGroup";

import { choiceButton, choiceGroup } from "./fieldStyles";
import { Icon } from "./Icon";
import { Tooltip } from "./Tooltip";

import type { Copy } from "@/core/copy";
import type { IconName } from "./Icon";

/** An answer drawn as a glyph alone, such as a theme's: `label` names it for assistive technology and in its tooltip. */
export type GlyphChoice = { id: string; glyph: IconName; label: Copy };

/**
 * A setting acting at once, each answer a glyph named by its tooltip, drawn as toggle buttons rather than radios, since a
 * tooltip opens from a button's own hover and focus, which a radio's hidden input never takes under a pointer.
 */
export function GlyphChoices({
  label,
  choices,
  value,
  onChange,
}: {
  label: Copy;
  choices: readonly GlyphChoice[];
  value: string | null;
  onChange: (id: string) => void;
}) {
  return (
    <ToggleButtonGroup
      aria-label={label}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={value === null ? [] : [value]}
      // Every choice's id is a string, and a single choice never goes empty, so one string comes back.
      onSelectionChange={(keys) => onChange(String([...keys][0]))}
      className={choiceGroup({ kind: "segmented" })}>
      {choices.map((choice) => (
        <Tooltip
          key={choice.id}
          label={choice.label}>
          <ToggleButton
            id={choice.id}
            aria-label={choice.label}
            data-kit-focus="ring"
            className={choiceButton({ kind: "segmented", content: "glyph" })}>
            <Icon
              glyph={choice.glyph}
              size={16}
            />
          </ToggleButton>
        </Tooltip>
      ))}
    </ToggleButtonGroup>
  );
}

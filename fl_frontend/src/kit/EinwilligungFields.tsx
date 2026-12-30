"use client";

import { useId, useState } from "react";

import { EINWILLIGUNG_WORDINGS } from "@/core/einwilligungWordings";

import { Checkbox } from "./Checkbox";
import { EinwilligungLine } from "./EinwilligungLine";
import { BoxGroup } from "./FieldGroup";

import type { Copy } from "@/core/copy";
import type { CurrentTextVersion, EinwilligungGroup } from "@/core/einwilligungWordings";
import type { FLEinwilligungChoice } from "@/core/generated/client/types";
import type { ComponentProps } from "react";

/** What the person's record holds, and whether a grant may be given here, `opens` naming when it may where it may not yet. */
type Held = { given: Readonly<Partial<Record<FLEinwilligungChoice, boolean>>>; givable: boolean; opens?: Copy };

/**
 * One choice's box, which follows what is stored: a refresh after a withdrawal elsewhere would keep it ticked, and the
 * next save give the consent back. A box beside it moved and not yet saved stays as the person left it.
 */
function ChoiceBox({ isGiven, ...box }: { isGiven: boolean } & Omit<ComponentProps<typeof Checkbox>, "isSelected" | "onChange">) {
  const [stored, setStored] = useState(isGiven);
  const [isTicked, setTicked] = useState(isGiven);
  if (stored !== isGiven) {
    setStored(isGiven);
    setTicked(isGiven);
  }
  return (
    <Checkbox
      {...box}
      isSelected={isTicked}
      onChange={setTicked}
    />
  );
}

function Group({ group, lineId, held }: { group: EinwilligungGroup; lineId: string; held?: Held }) {
  const ownLine = useId();
  const asksItself = "line" in group;
  const boxes = group.boxes.map(({ choice, label }) => {
    const isGiven = held?.given[choice] === true;
    const isClosed = held?.givable === false && !isGiven;
    return (
      <ChoiceBox
        key={choice}
        name={choice}
        label={{ record: label }}
        aria-describedby={asksItself ? `${ownLine} ${lineId}` : undefined}
        isGiven={isGiven}
        isDisabled={isClosed}
        description={isClosed ? held.opens : undefined}
      />
    );
  });
  return asksItself ? (
    <>
      {boxes}
      <EinwilligungLine
        id={ownLine}
        line={group.line}
      />
    </>
  ) : (
    <BoxGroup
      question={{ record: group.question }}
      describedBy={lineId}>
      {boxes}
    </BoxGroup>
  );
}

/**
 * The consents one kind of person is asked, a box for each under the choice's own name, in the words `textVersion` labels.
 * With nothing `held` every box starts empty, since a box ticked beforehand records a consent nobody gave.
 */
export function EinwilligungFields({ textVersion, held }: { textVersion: CurrentTextVersion; held?: Held }) {
  const lineId = useId();
  const { groups, line } = EINWILLIGUNG_WORDINGS[textVersion];
  return (
    <>
      {groups.map((group, index) => (
        <Group
          key={index}
          group={group}
          lineId={lineId}
          held={held}
        />
      ))}
      <EinwilligungLine
        id={lineId}
        line={line}
      />
    </>
  );
}

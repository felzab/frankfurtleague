"use client";

import { useId } from "react";

import { EINWILLIGUNG_WORDINGS } from "@/core/einwilligungWordings";

import { Checkbox } from "./Checkbox";
import { EinwilligungLine } from "./EinwilligungLine";
import { BoxGroup } from "./FieldGroup";

import type { Copy } from "@/core/copy";
import type { CurrentTextVersion, EinwilligungGroup } from "@/core/einwilligungWordings";
import type { FLEinwilligungChoice } from "@/core/generated/client/types";

/** What the person's record holds, and whether a grant may be given here, `opens` naming when it may where it may not yet. */
type Held = { given: Readonly<Partial<Record<FLEinwilligungChoice, boolean>>>; givable: boolean; opens?: Copy };

function Group({ group, lineId, held }: { group: EinwilligungGroup; lineId: string; held?: Held }) {
  const ownLine = useId();
  const asksItself = "line" in group;
  const boxes = group.boxes.map(({ choice, label }) => {
    const isGiven = held?.given[choice] === true;
    const isClosed = held?.givable === false && !isGiven;
    return (
      <Checkbox
        key={choice}
        name={choice}
        label={{ record: label }}
        aria-describedby={asksItself ? `${ownLine} ${lineId}` : undefined}
        defaultSelected={isGiven}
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

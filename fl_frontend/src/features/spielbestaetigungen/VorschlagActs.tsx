"use client";

import { COPY } from "@/core/copy/shared";
import { ConfirmDialog } from "@/kit/ConfirmDialog";
import { useLocked } from "@/kit/draftUnsaved";
import { MailRow } from "@/kit/MailRow";

import { adoptVorschlag, discardVorschlag } from "./adoptVorschlag";

import type { Copy } from "@/core/copy";
import type { Fact } from "@/kit/Facts";

/** One question's words: its short sentence, and the facts it rests on. */
type Question = { consequence: Copy; facts: ReadonlyArray<Fact> };

const SUBJECT = COPY.spielplan.vorschlag;

/**
 * A club's proposed date on its row, „Übernehmen“ and „Verwerfen“ each asked once since neither is undone, both locked in
 * the match editor while its draft holds unsaved changes, which a move would turn away as stale.
 */
export function VorschlagActs({
  id,
  adopt,
  discard,
}: {
  /** The club's confirmation row both acts write. */
  id: string;
  adopt: Question;
  discard: Question;
}) {
  const locked = useLocked(undefined);
  const lock = locked === undefined ? {} : { locked };
  return (
    <>
      <ConfirmDialog
        question={{
          verb: "adopt",
          subject: SUBJECT,
          consequence: adopt.consequence,
          facts: adopt.facts,
          mail: (
            <MailRow
              kind="spiel_request"
              case="moved"
            />
          ),
          tone: "primary",
        }}
        onConfirm={() => adoptVorschlag({ id })}
        trigger={{ label: COPY.shared.verb.adopt, variant: "primary", ...lock }}
      />
      <ConfirmDialog
        // Keeping the stored date destroys nothing, so its question asks in the neutral primary, as „Übernehmen“'s does.
        question={{
          verb: "discard",
          subject: SUBJECT,
          consequence: discard.consequence,
          facts: discard.facts,
          mail: (
            <MailRow
              kind="spiel_vorschlag_discarded"
              case="default"
            />
          ),
          tone: "primary",
        }}
        onConfirm={() => discardVorschlag({ id })}
        trigger={{ label: COPY.shared.verb.discard, ...lock }}
      />
    </>
  );
}

"use client";

import { useState } from "react";

import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { Dialog } from "@/kit/Dialog";
import { Facts } from "@/kit/Facts";
import { RadioGroup } from "@/kit/RadioGroup";

import { admitRegistrierung, declineRegistrierung } from "./decideRegistrierung";

import type { ActionAnswer } from "@/core/action";
import type { Copy } from "@/core/copy";
import type { Fact } from "@/kit/Facts";
import type { HeldOpen } from "@/kit/useOpenUntilHidden";

const WORDS = AREA_COPY.team.registrierung;

type Decided = { registrierung_id: string };

/**
 * `asks` where the stored person's details differ, so that the team answers whether the registration is that person;
 * `locked` stops the admission alone, `barred` the decline too, for a person whose seats bind the team to nothing.
 */
export type Admission =
  | { kind: "locked"; reason: Copy }
  | { kind: "barred"; reason: Copy }
  | { kind: "once"; spieler_id: string | null }
  | { kind: "asks"; spieler_id: string; name: string };

export type RegistrierungEntry = { decided: Decided; name: string; notes?: Copy; facts: readonly Fact[]; admission: Admission };

const SAME = "same";
const OTHER = "other";

async function admitted({ decided, admission }: RegistrierungEntry, declines: boolean): Promise<ActionAnswer> {
  // The locked act sends nothing; the reason answers all the same should a press reach here.
  if (admission.kind === "locked" || admission.kind === "barred") return { ok: false, reason: admission.reason };
  if (declines) return declineRegistrierung({ ...decided, reason: "other_person" });
  return admitRegistrierung({ ...decided, spieler_id: admission.spieler_id });
}

/**
 * „Registrierung ablehnen“ is asked first, since nothing on the page takes a decline back, and no answer stands chosen, since
 * admitting another person would write them over the stored one's record.
 */
export function RegistrierungDialog({ entry, open }: { entry: RegistrierungEntry; open: HeldOpen }) {
  const { decided, name, notes, facts, admission } = entry;
  const [answer, setAnswer] = useState<string | null>(null);
  // An answer holds for one opening on one pupil, dropped as the next opens, so the act keeps its word while it closes.
  const asked = open.isOpen ? decided.registrierung_id : null;
  const [lastAsked, setLastAsked] = useState(asked);
  if (asked !== lastAsked) {
    setLastAsked(asked);
    if (asked !== null) setAnswer(null);
  }
  // One reading for the button's word, its look and its act: a page read again under the open dialog can take the question away.
  const declines = admission.kind === "asks" && answer === OTHER;
  return (
    <Dialog
      title={{ record: name }}
      {...(notes === undefined ? {} : { lead: notes })}
      act={{ verb: declines ? "decline" : "admit" }}
      tone={declines ? "danger" : "primary"}
      run={() => admitted(entry, declines)}
      // Its one box, the same-person answer, is the dialog's own, which no lane reads.
      rules={{ answer: { required: true } }}
      {...(admission.kind === "locked" || admission.kind === "barred" ? { locked: admission.reason } : {})}
      open={open}
      {...(admission.kind === "barred"
        ? {}
        : {
            danger: {
              name: COPY.shared.withObject(COPY.page.registrierung, "decline"),
              confirm: {
                verb: "decline",
                subject: COPY.page.registrierung,
                consequence: WORDS.declineConsequence,
                // Whose registration it is, mailed or not: a decline names its pupil, which the dialog's title does no longer.
                facts: [{ label: COPY.shared.name, value: { record: name } }],
                // A refusal destroys what was sent: the one outlined danger look, its question's press the red fill.
                tone: "danger",
                onConfirm: () => declineRegistrierung({ ...decided, reason: null }),
              },
            },
          })}>
      <Facts facts={facts} />
      {admission.kind === "asks" && (
        <RadioGroup
          label={WORDS.earlierEntry({ record: admission.name })}
          name="answer"
          layout="cards"
          value={answer}
          onChange={setAnswer}
          choices={[
            { id: SAME, label: WORDS.admitAs },
            { id: OTHER, label: WORDS.otherPerson },
          ]}
        />
      )}
    </Dialog>
  );
}

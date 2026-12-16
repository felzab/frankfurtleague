"use client";

import { Fragment, useId } from "react";

import { ACCOUNT_COPY } from "@/core/copy/account";
import { COPY } from "@/core/copy/shared";
import { EINWILLIGUNG_WORDINGS } from "@/core/einwilligungWordings";
import { AccountBox } from "@/kit/AccountBox";
import { Checkbox } from "@/kit/Checkbox";
import { EinwilligungLine } from "@/kit/EinwilligungLine";
import { Facts } from "@/kit/Facts";
import { PictureBox } from "@/kit/PictureBox";
import { RadioGroup } from "@/kit/RadioGroup";

import { removePhoto, uploadPhoto } from "./photoActs";
import { saveEinwilligung } from "./saveEinwilligung";

import type { Copy, Words } from "@/core/copy";
import type {
  FLEinwilligungScope,
  FLKontaktKenntnisnahmeScope,
  FLSchiedsrichterTextVersions,
  FLSeatTextVersions,
  FLSpielerTextVersions,
} from "@/core/generated/client/types";
import type { Fact } from "@/kit/Facts";

export type Entry = {
  readonly id: string;
  readonly title: Words;
  readonly description: Copy;
  readonly facts: readonly Fact[];
  readonly carry: Readonly<Record<string, string>>;
  readonly labels: FLSpielerTextVersions | FLSchiedsrichterTextVersions | FLSeatTextVersions;
  readonly scope: FLEinwilligungScope | FLKontaktKenntnisnahmeScope;
  readonly media: boolean;
  /** A grant may be given here; where not, the box takes withdrawals alone. */
  readonly givable: boolean;
  /** When a grant opens, on an entry still waiting on a decision: the note under each choice closed until then. */
  readonly opens?: Copy;
  /** The id of a pupil's own photo, boxed under their entry; every other kind of record holds none. */
  readonly photo?: string | null;
};

const closedIf = (isDisabled: boolean, { opens }: Entry) => ({ isDisabled, description: isDisabled ? opens : undefined });

function ScopeChoice({ entry }: { entry: Entry }) {
  const lineId = useId();
  const wording = EINWILLIGUNG_WORDINGS[entry.labels.scope];
  if (!("question" in wording)) {
    const held = entry.scope === "kontakt_data_whatsapp";
    return (
      <>
        <Checkbox
          label={{ record: wording.label }}
          aria-describedby={lineId}
          name="scope"
          defaultSelected={held}
          {...closedIf(!entry.givable && !held, entry)}
        />
        <EinwilligungLine
          id={lineId}
          line={wording.line}
        />
      </>
    );
  }
  return (
    <>
      <RadioGroup
        label={{ record: wording.question }}
        aria-describedby={lineId}
        name="scope"
        defaultValue={entry.scope}
        choices={(["kader_public", "internal"] as const).map((value) => ({
          id: value,
          label: { record: wording.options[value] },
          ...closedIf(!entry.givable && value === "kader_public" && entry.scope !== value, entry),
        }))}
      />
      <EinwilligungLine
        id={lineId}
        line={wording.line}
      />
    </>
  );
}

function MediaChoice({ entry }: { entry: Entry }) {
  const lineId = useId();
  const media = EINWILLIGUNG_WORDINGS[entry.labels.media];
  return (
    <>
      <Checkbox
        label={{ record: media.label }}
        aria-describedby={lineId}
        name="media"
        defaultSelected={entry.media}
        {...closedIf(!entry.givable && !entry.media, entry)}
      />
      <EinwilligungLine
        id={lineId}
        line={media.line}
      />
    </>
  );
}

export function EntriesBoxes({
  entries,
  holder,
}: {
  entries: readonly Entry[];
  /** The address the page is drawn for, which every save posts. */
  holder: string;
}) {
  return entries.map((entry) => (
    <Fragment key={entry.id}>
      <AccountBox
        title={entry.title}
        description={entry.description}
        act={{
          run: saveEinwilligung,
          carry: { ...entry.carry, "text_versions.scope": entry.labels.scope, "text_versions.media": entry.labels.media, holder },
          button: { label: COPY.shared.verb.save, variant: "primary" },
          done: COPY.shared.toast.done.save,
        }}>
        <Facts
          look="free"
          facts={entry.facts}
        />
        <ScopeChoice entry={entry} />
        <MediaChoice entry={entry} />
      </AccountBox>
      {entry.photo !== undefined && (
        <PictureBox
          kind="spieler"
          description={ACCOUNT_COPY.photo.description}
          picture={entry.photo}
          isLocked={!entry.media || entry.scope !== "kader_public"}
          upload={uploadPhoto}
          remove={removePhoto}
          carry={{ holder }}
        />
      )}
    </Fragment>
  ));
}

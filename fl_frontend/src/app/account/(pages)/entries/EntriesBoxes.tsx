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
  FLSpielerPhoto,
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
  /** A pupil's own photo, boxed under their entry; every other kind of record holds none. */
  readonly photo?: FLSpielerPhoto | null;
};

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
          isDisabled={!entry.givable && !held}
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
          isDisabled: !entry.givable && value === "kader_public" && entry.scope !== value,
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
        isDisabled={!entry.givable && !entry.media}
      />
      <EinwilligungLine
        id={lineId}
        line={media.line}
      />
    </>
  );
}

/** Without the media consent nothing may be uploaded, while a withheld name only keeps the photo from showing. */
function withheldOf({ scope, media }: Entry): { reason: Copy; closed?: true } | undefined {
  const reason = ACCOUNT_COPY.photo.withheld;
  if (!media) return { reason, closed: true };
  return scope === "kader_public" ? undefined : { reason };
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
          withheld={withheldOf(entry)}
          upload={uploadPhoto}
          remove={removePhoto}
          carry={{ holder }}
        />
      )}
    </Fragment>
  ));
}

import { Fragment } from "react";

import { ACCOUNT_COPY } from "@/core/copy/account";
import { COPY } from "@/core/copy/shared";
import { AccountBox } from "@/kit/AccountBox";
import { EinwilligungFields } from "@/kit/EinwilligungFields";
import { Facts } from "@/kit/Facts";
import { PictureBox } from "@/kit/PictureBox";

import { removePhoto, uploadPhoto } from "./photoActs";
import { saveEinwilligung } from "./saveEinwilligung";

import type { Copy, Words } from "@/core/copy";
import type { CurrentTextVersion } from "@/core/einwilligungWordings";
import type { FLEinwilligungChoice, FLPersonChoices, FLSeatChoices } from "@/core/generated/client/types";
import type { Fact } from "@/kit/Facts";

export type Entry = {
  readonly id: string;
  readonly title: Words;
  readonly description: Copy;
  readonly facts: readonly Fact[];
  readonly carry: Readonly<Record<string, string>>;
  readonly textVersion: CurrentTextVersion;
  readonly einwilligung: FLPersonChoices | FLSeatChoices;
  /** A grant may be given here; where not, the box takes withdrawals alone. */
  readonly givable: boolean;
  /** When a grant opens, on an entry still waiting on a decision: the note under each box closed until then. */
  readonly opens?: Copy;
  /** A pupil's own photo, boxed under their entry and locked without both consents for the website; no other kind holds one. */
  readonly photo?: { readonly id: string | null; readonly isLocked: boolean };
};

/** The choices a record gives, which its save tells the moved boxes by. */
const givenIn = (einwilligung: Entry["einwilligung"]): string =>
  (Object.entries(einwilligung) as [FLEinwilligungChoice, boolean][]).flatMap(([choice, given]) => (given ? [choice] : [])).join(",");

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
          carry: { ...entry.carry, text_version: entry.textVersion, shown: givenIn(entry.einwilligung), holder },
          button: { label: COPY.shared.verb.save, variant: "primary" },
          done: COPY.shared.toast.done.save,
        }}>
        <Facts
          look="free"
          facts={entry.facts}
        />
        {/* Keyed by what is stored: a refresh after a withdrawal elsewhere would keep its box ticked, and the next save give it back. */}
        <EinwilligungFields
          key={givenIn(entry.einwilligung)}
          textVersion={entry.textVersion}
          held={{ given: entry.einwilligung, givable: entry.givable, opens: entry.opens }}
        />
      </AccountBox>
      {entry.photo !== undefined && (
        <PictureBox
          kind="spieler"
          description={ACCOUNT_COPY.photo.description}
          picture={entry.photo.id}
          isLocked={entry.photo.isLocked}
          upload={uploadPhoto}
          remove={removePhoto}
          carry={{ holder }}
        />
      )}
    </Fragment>
  ));
}

import { cache } from "react";
import { notFound } from "next/navigation";

import { COPY } from "@/core/copy/shared";
import { formatNumber } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { calendarAddress } from "@/features/calendar/address";
import { isPastPublicSaison, isPublicSaison } from "@/features/saisons/resolvers";
import { headedSpielOf } from "@/features/spiele/blocks";
import { getSpielerSaisonSelf } from "@/features/spieler/queries";
import { rowChip } from "@/features/spieler/rowChip";
import { CalendarMenu } from "@/kit/CalendarMenu";
import { ReadPage } from "@/kit/ReadPage";

import { isOwnSaison } from "../../ownSaison";
import { spielChipOf } from "./spielChip";

import type { FLSpielerSelfKaderRow } from "@/core/generated/client/types";
import type { ReadRecord } from "@/kit/ReadPage";
import type { StatTile } from "@/kit/StatTiles";

const WORDS = COPY.kader;

/** The pupil's own season, `null` where none of their records or no squad row of theirs stands in it. */
export const saisonOf = cache(async (saison: string) => {
  if (!(await isOwnSaison("spieler", saison))) return null;
  const { kader, spiele } = await getSpielerSaisonSelf(saison);
  return kader === null ? null : { kader, spiele };
});

const factOf = (value: string | null) => (value === null ? COPY.shared.noValue : { record: value });

function tilesOf(saison: string, kader: FLSpielerSelfKaderRow, isPublic: boolean): readonly [StatTile, StatTile, StatTile, StatTile, StatTile] {
  // The pupil's own page shows no mark of a shared number.
  const chip = rowChip({ ...kader, nummer_double: false });
  return [
    {
      label: COPY.shared.facts.team,
      value: { record: kader.team_name },
      words: true,
      // A planned season's club page answers not found to everyone, its own pupils included.
      ...(isPublic ? { href: ROUTES.team.path(saison, kader.team_id) } : {}),
      ...(chip === undefined ? {} : { chip }),
    },
    { label: WORDS.nummer, value: factOf(kader.nummer) },
    { label: WORDS.position, value: factOf(kader.position), words: true },
    { label: WORDS.stufe, value: factOf(kader.stufe), words: true },
    { label: COPY.shared.tore, value: { record: formatNumber(kader.tore) } },
  ];
}

const TITLE = { route: "spielerOverview" } as const;

const SPIELE = { title: COPY.page.spiele, kind: "spiele", empty: { kind: "none", plural: COPY.page.spiele, glyph: "spielplan" } } as const;

async function readSaison(of: Promise<string | null>): Promise<ReadRecord> {
  const saison = await of;
  if (saison === null) return { title: TITLE, groups: [{ ...SPIELE, spiele: [] }] };
  const read = await saisonOf(saison);
  if (read === null) notFound();
  const { kader, spiele } = read;
  const deregistered = kader.inactive_since !== null;
  const isPublic = await isPublicSaison(saison);
  return {
    title: TITLE,
    groups: [
      { kind: "tiles", tiles: { layout: "five", items: tilesOf(saison, kader, isPublic) } },
      {
        ...SPIELE,
        // A planned season's feed answers not found, as its club page does, and a finished one's brings nothing new.
        ...(isPublic && !(await isPastPublicSaison(saison))
          ? {
              end: <CalendarMenu address={calendarAddress(saison, kader.team_id)} />,
            }
          : {}),
        spiele: spiele.map((spiel) => {
          const chip = spielChipOf(spiel, deregistered);
          const { head, spiel: row } = headedSpielOf(spiel, isPublic);
          return { head, spiel: { ...row, ...(chip === undefined ? {} : { chip }) } };
        }),
      },
    ],
  };
}

/** A pupil's own Übersicht of one season, with no act, since what a pupil may change is Konto's. */
export function SpielerOverview({ saison }: { saison: Promise<string | null> }) {
  return (
    <ReadPage
      scope="area"
      width="content"
      record={readSaison(saison)}
    />
  );
}

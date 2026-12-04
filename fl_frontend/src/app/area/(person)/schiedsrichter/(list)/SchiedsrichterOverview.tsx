import { cache } from "react";
import { notFound } from "next/navigation";

import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { isPublicSaison } from "@/features/saisons/resolvers";
import { getOwnSpiele } from "@/features/schiedsrichter/queries";
import { headedMatchOf, matchName, whenOf } from "@/features/spiele/blocks";
import { EmptyBox } from "@/kit/EmptyState";
import { ListPage } from "@/kit/ListPage";
import { ListCard } from "@/kit/ListTable";
import { SpielCards } from "@/kit/SpielCards";
import { AGREED_CHIP, DECLINED_CHIP, EXPIRED_CHIP, owedChip } from "@/kit/stateChips";

import { isOwnSaison } from "../../ownSaison";
import { EinteilungActs } from "./[saison]/EinteilungActs";

import type { FLSchiedsrichterSpiel } from "@/core/generated/client/types";
import type { CardActRowProps } from "@/kit/Card";
import type { ChipProps } from "@/kit/Chip";
import type { SpielRowProps } from "@/kit/SpielRow";
import type { Route } from "next";

/** `null` for a season none of the referee's bookings stands in. */
export const spieleOf = cache(async (saison: string) => {
  if (!(await isOwnSaison("schiedsrichter", saison))) return null;
  return getOwnSpiele(saison);
});

/** A booking still to answer before its kick-off, which the „Termine“ card carries the two answers for. */
const isOpen = (spiel: FLSchiedsrichterSpiel) => spiel.state === "valid" && !spiel.past;

/**
 * The first chip that holds, a report owed outranking even an event; a booking a reinstated call-off ended, one the
 * league is to ask again and one never asked carry none.
 */
function chipOf(spiel: FLSchiedsrichterSpiel, befell: ChipProps | undefined): ChipProps | undefined {
  if (spiel.bericht_owed) return owedChip(SERVER_COPY.overview.missing(COPY.spielplan.spielbericht));
  if (befell !== undefined) return befell;
  if (!spiel.officiates) return { tone: "neutral", label: SERVER_COPY.area.schiedsrichter.unbooked };
  if (spiel.state === "cancelled") return undefined;
  if (spiel.state === "declined") return DECLINED_CHIP;
  if (isOpen(spiel)) return owedChip(SERVER_COPY.overview.missing(COPY.spielplan.answer));
  if (spiel.submitted_at !== null) return { tone: "success", label: AREA_COPY.schiedsrichter.reported };
  if (spiel.state === "agreed") return AGREED_CHIP;
  if (spiel.state === "expired") return EXPIRED_CHIP;
  return undefined;
}

/** A club's exit that took the referee off a game leaves its report refused them, a stored one included. */
const opensBericht = (spiel: FLSchiedsrichterSpiel) => spiel.reportable || (spiel.officiates && spiel.submitted_at !== null);

/**
 * The match report where one is written or read, else the match's pop-up, which a season not yet public leaves out,
 * since its match pages answer not found.
 */
function hrefOf(spiel: FLSchiedsrichterSpiel, saison: string, row: Pick<SpielRowProps, "href">): Route | undefined {
  return opensBericht(spiel) ? ROUTES.schiedsrichterSpielbericht.path(saison, spiel.id) : row.href;
}

function headedOf(spiel: FLSchiedsrichterSpiel, saison: string, isPublic: boolean) {
  const { head, spiel: row } = headedMatchOf(spiel, isPublic);
  const chip = chipOf(spiel, row.chip);
  const href = hrefOf(spiel, saison, row);
  return { head, spiel: { ...row, ...(chip === undefined ? {} : { chip }), ...(href === undefined ? {} : { href }) } };
}

function openRowOf(spiel: FLSchiedsrichterSpiel & { spielbestaetigung_id: string }, saison: string, isPublic: boolean) {
  const name = matchName(spiel.team1?.name ?? null, spiel.team2?.name ?? null);
  const href = hrefOf(spiel, saison, headedMatchOf(spiel, isPublic).spiel);
  return {
    id: spiel.spielbestaetigung_id,
    name,
    ...(href === undefined ? {} : { href }),
    line: COPY.shared.line([whenOf(spiel), spiel.spielort === null ? null : { record: spiel.spielort.name }]),
    acts: (
      <EinteilungActs
        id={spiel.spielbestaetigung_id}
        spiel={name}
      />
    ),
  } satisfies CardActRowProps & { id: string };
}

const hasRow = (spiel: FLSchiedsrichterSpiel): spiel is FLSchiedsrichterSpiel & { spielbestaetigung_id: string } =>
  spiel.spielbestaetigung_id !== null;

async function gamesIn(saison: string | null) {
  if (saison === null) return { open: [], spiele: [] };
  const [read, isPublic] = await Promise.all([spieleOf(saison), isPublicSaison(saison)]);
  if (read === null) notFound();
  return {
    open: read.spiele
      .filter(isOpen)
      .filter(hasRow)
      .map((spiel) => openRowOf(spiel, saison, isPublic)),
    spiele: read.spiele.map((spiel) => headedOf(spiel, saison, isPublic)),
  };
}

async function readSpiele(of: Promise<string | null>) {
  const { open, spiele } = await gamesIn(await of);
  return (
    <>
      <ListCard
        title={SERVER_COPY.overview.card.dates}
        rows={open}
      />
      {spiele.length === 0 ? (
        <EmptyBox
          kind="none"
          plural={COPY.page.spiele}
          glyph="spielplan"
        />
      ) : (
        <SpielCards groups={spiele} />
      )}
    </>
  );
}

export function SchiedsrichterOverview({ saison }: { saison: Promise<string | null> }) {
  return (
    <ListPage
      head={{ scope: "area", title: { route: "schiedsrichterOverview" } }}
      list={{ kind: "drawn", content: readSpiele(saison) }}
    />
  );
}

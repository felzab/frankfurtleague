import { cache } from "react";
import { notFound } from "next/navigation";

import { now } from "@/core/clock";
import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { dayIn } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getAccountEinwilligungen } from "@/features/account/queries";
import { spielTroubleOf } from "@/features/account/spielTrouble";
import { isPastPublicSaison, isPublicSaison } from "@/features/saisons/resolvers";
import { getOwnSpiele } from "@/features/schiedsrichter/queries";
import { headedSpielOf, spielName, whenOf } from "@/features/spiele/blocks";
import { EmptyBox } from "@/kit/EmptyState";
import { ListPage } from "@/kit/ListPage";
import { ListCard } from "@/kit/ListTable";
import { SpielCards } from "@/kit/SpielCards";
import { AGREED_CHIP, DECLINED_CHIP, EXPIRED_CHIP, owedChip } from "@/kit/stateChips";

import { isOwnSaison } from "../../../ownSaison";
import { EinsatzActs } from "./EinsatzActs";

import type { FLSchiedsrichterSpiel } from "@/core/generated/client/types";
import type { CalloutProps } from "@/kit/Callout";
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

const BERICHT_OWED = owedChip(SERVER_COPY.overview.missing(COPY.spielplan.spielbericht));

/**
 * The first chip that holds, a report owed outranking even an event; a booking a reinstated call-off ended, one the
 * league is to ask again and one never asked carry the row's own.
 */
function chipOf(spiel: FLSchiedsrichterSpiel, befell: ChipProps | undefined): ChipProps | undefined {
  if (spiel.bericht_owed) return BERICHT_OWED;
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
  const { head, spiel: row } = headedSpielOf(spiel, isPublic);
  const chip = chipOf(spiel, spiel.sonderereignis === null ? undefined : row.chip);
  const href = hrefOf(spiel, saison, row);
  return { head, spiel: { ...row, ...(chip === undefined ? {} : { chip }), ...(href === undefined ? {} : { href }) } };
}

const hasRow = (spiel: FLSchiedsrichterSpiel): spiel is FLSchiedsrichterSpiel & { spielbestaetigung_id: string } =>
  spiel.spielbestaetigung_id !== null;

/** A game's row in the „Termine“ card where the referee still owes its report or a booking's answer, else none. */
function openRowsOf(spiel: FLSchiedsrichterSpiel, saison: string, isPublic: boolean): (CardActRowProps & { id: string })[] {
  const name = spielName(spiel.team1?.name ?? null, spiel.team2?.name ?? null);
  const href = hrefOf(spiel, saison, headedSpielOf(spiel, isPublic).spiel);
  const row = {
    id: spiel.id,
    name,
    ...(href === undefined ? {} : { href }),
    line: COPY.shared.line([whenOf(spiel), spiel.spielort === null ? null : { record: spiel.spielort.name }]),
  };
  if (spiel.bericht_owed) return [{ ...row, chip: BERICHT_OWED }];
  if (!isOpen(spiel) || !hasRow(spiel)) return [];
  return [
    {
      ...row,
      acts: (
        <EinsatzActs
          id={spiel.spielbestaetigung_id}
          spiel={name}
        />
      ),
    },
  ];
}

async function gamesIn(saison: string | null) {
  if (saison === null) return { open: [], spiele: [] };
  const [read, isPublic] = await Promise.all([spieleOf(saison), isPublicSaison(saison)]);
  if (read === null) notFound();
  return {
    open: read.spiele.flatMap((spiel) => openRowsOf(spiel, saison, isPublic)),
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

/**
 * The licence still to show while the league has seen none that runs today, since it books nobody before; else where
 * to turn on a match's day, for a season not yet finished, which alone has match days to come.
 */
async function calloutOf(of: Promise<string | null>): Promise<CalloutProps | null> {
  const saison = await of;
  // Judged first, since the account read asks for no Funktion and an ended sign-in would fail it rather than redirect.
  if (saison !== null && !(await isOwnSaison("schiedsrichter", saison))) return null;
  const { schiedsrichter } = await getAccountEinwilligungen();
  const today = dayIn(now());
  // `givable` marks the live record: a retired one of the same address may keep its empty day for good.
  if (schiedsrichter.some((entry) => entry.givable && (entry.schein_expires_on === null || entry.schein_expires_on < today)))
    return { tone: "info", title: SERVER_COPY.area.schiedsrichter.schein, text: SERVER_COPY.schiedsrichterConfirmation.scheinShow };
  return saison === null || (await isPastPublicSaison(saison)) ? null : spielTroubleOf();
}

export function SchiedsrichterOverview({ saison }: { saison: Promise<string | null> }) {
  return (
    <ListPage
      head={{ scope: "area", title: { route: "schiedsrichterOverview" } }}
      callout={calloutOf(saison)}
      list={{ kind: "drawn", content: readSpiele(saison) }}
    />
  );
}

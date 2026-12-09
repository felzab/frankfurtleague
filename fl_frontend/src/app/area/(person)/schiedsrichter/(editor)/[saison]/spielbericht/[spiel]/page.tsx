import { cache } from "react";
import { notFound } from "next/navigation";

import { boxRulesOf } from "@/core/action";
import { KONTAKT_LINK } from "@/core/brand";
import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { refusedAs } from "@/core/errors";
import { dayOf, timeOf } from "@/core/format";
import { CustomObjectIdStringSchema } from "@/core/objectId";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { requireRole } from "@/features/roles/personGuards";
import { isPublicSaison } from "@/features/saisons/resolvers";
import { getOwnSpielbericht } from "@/features/spielberichte/queries";
import { sonderereignisChipOf, spielName, spielTitle } from "@/features/spiele/blocks";
import { byShirtNumber, spielerName } from "@/features/spieler/spielerName";
import { StatusPage } from "@/kit/StatusPage";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import { BerichtEditor } from "./BerichtEditor";
import { valuesOf } from "./berichtValues";
import { saveBericht } from "./saveBericht";

import type { Copy } from "@/core/copy";
import type { Code, FLSpielberichtSchiedsrichterResponse, FLSpielberichtSpieler, FLSpielSide } from "@/core/generated/client/types";
import type { CalloutProps } from "@/kit/Callout";
import type { Option } from "@/kit/OptionList";
import type { PageTitle } from "@/kit/RailFrame";
import type { Metadata } from "next";

type Props = PageProps<"/area/schiedsrichter/[saison]/spielbericht/[spiel]">;

type Segments = { saison: string; spiel: string };

const WORDS = AREA_COPY.schiedsrichter.spielbericht;

const address = ({ saison, spiel }: Segments) => ROUTES.schiedsrichterSpielbericht.path(saison, spiel);

const UNBOOKED: ReadonlySet<Code> = new Set<Code>(["bericht_not_officiated"]);

/** A referee gives the league no WhatsApp choice, so their match-day trouble goes to its mailbox; a past season's has none. */
const TROUBLE: CalloutProps = { tone: "info", title: AREA_COPY.spieltagTrouble.title, text: AREA_COPY.spieltagTrouble.byMail(KONTAKT_LINK) };

/**
 * `unbooked` for a fixture booked to another referee, or one a club's exit took them off; `null` for a malformed id, a
 * fixture that does not exist and one of another season.
 */
const find = cache(async (saison: string, spiel: string): Promise<FLSpielberichtSchiedsrichterResponse | "unbooked" | null> => {
  await requireRole("schiedsrichter", address({ saison, spiel }));
  const id = CustomObjectIdStringSchema.safeParse(spiel);
  if (!id.success) return null;
  try {
    const read = await getOwnSpielbericht(id.data);
    return read === null || read.spiel.saison_id !== saison ? null : read;
  } catch (error) {
    if (refusedAs(error, UNBOOKED)) return "unbooked";
    throw error;
  }
});

const findIn = async (params: Props["params"]) => {
  const { saison, spiel } = await params;
  return find(saison, spiel);
};

const titleOf = ({ spiel }: FLSpielberichtSchiedsrichterResponse): PageTitle =>
  spielTitle(spiel.team1?.name ?? null, spiel.team2?.name ?? null);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(findIn(params), async (found) =>
    pageMetadata(ROUTES.schiedsrichterSpielbericht, address(await params), {
      title: found === "unbooked" ? COPY.spielplan.spielbericht : spielName(found.spiel.team1?.name ?? null, found.spiel.team2?.name ?? null),
    }),
  );
}

function optionOf({ spieler_id: id, nummer, first_name: first, last_name: last }: FLSpielberichtSpieler): Option {
  const name = spielerName({ first_name: first, last_name: last });
  return { id, label: { record: COPY.shared.line([nummer === null ? null : { record: nummer }, name]) } };
}

/** A squad by shirt number, then those wearing none by name as served, so a typed „7“ lists 7 above 17. */
const squadOf = (kader: readonly FLSpielberichtSpieler[]): Option[] => kader.toSorted(byShirtNumber).map(optionOf);

/**
 * A pupil a stored row names outside the squad is kept, disabled, so the row shows its name; a side fielding another
 * club since offers its squad alone, since its rows naming the old club's pupils have lost them.
 */
function kaderOf(read: FLSpielberichtSchiedsrichterResponse): Record<FLSpielSide, Option[]> {
  const stored = read.bericht;
  const sideOf = (side: FLSpielSide): Option[] => {
    if (read.sides_changed.includes(side)) return squadOf(read.kader[side]);
    const named = new Set(
      [...(stored?.scorers ?? []), ...(stored?.cards ?? [])].filter((row) => row.side === side).map((row) => row.spieler_id),
    );
    const kept = read.named
      .filter((spieler) => named.has(spieler.spieler_id) && !read.kader[side].some((own) => own.spieler_id === spieler.spieler_id))
      .map((spieler): Option => ({ ...optionOf(spieler), isDisabled: true, note: COPY.kader.deregistered }));
    return [...squadOf(read.kader[side]), ...kept];
  };
  return { team1: sideOf("team1"), team2: sideOf("team2") };
}

function card(title: PageTitle, tone: "info" | "warn" | "danger", said: Copy, saison: string) {
  return (
    <StatusPage
      scope="area"
      title={title}
      card={{ tone, title: said, next: { label: COPY.shared.end.toOverview, href: ROUTES.schiedsrichterOverview.path(saison) } }}
    />
  );
}

export default async function SpielberichtPage({ params }: Props) {
  const { saison } = await params;
  const found = await findIn(params);
  if (found === null) notFound();
  if (found === "unbooked") return card(COPY.spielplan.spielbericht, "warn", SERVER_COPY.area.schiedsrichter.unbooked, saison);

  const { spiel } = found;
  const title = titleOf(found);
  // A finished season's stored report is read, never written (`saison_past`), whatever became of its fixture since.
  if (!found.completed || found.bericht === null) {
    // The write's own refusals a page can foresee from the fixture it serves, stated before any press meets them, and
    // after the season the reason its fixture took no report.
    if (spiel.sonderereignis === "ausgefallen" || spiel.sonderereignis === "annulliert") {
      return card(title, "danger", WORDS.befell[spiel.sonderereignis], saison);
    }
    const day = dayOf(spiel.date);
    if (day === null) return card(title, "info", COPY.spielplan.when(null, null), saison);
    // A finished season's form takes no report, so one never written has nothing to show.
    if (found.completed) return card(title, "info", SERVER_COPY.area.schiedsrichter.unreported, saison);
    // The backend judges the kick-off on Germany's clock, as the write's `bericht_not_played` does.
    if (!found.reportable) {
      return card(title, "info", SERVER_COPY.area.schiedsrichter.spielberichtFrom(COPY.spielplan.when(day, timeOf(spiel.time))), saison);
    }
  }

  // The form tells its two sides apart, so a side the knockout has not settled goes by its place, never „Noch offen“ twice.
  const sideOf = (side: FLSpielSide) => {
    const team = found.spiel[side];
    return team === null
      ? { name: COPY.shared.teamPair[side], plaque: null }
      : { name: { record: team.name }, plaque: { record: team.shorthand } };
  };

  return (
    <BerichtEditor
      title={title}
      {...(spiel.sonderereignis === null
        ? {}
        : { chip: sonderereignisChipOf(spiel.sonderereignis, spiel.team1?.name ?? null, spiel.team2?.name ?? null) })}
      lead={COPY.shared.line([
        COPY.spielplan.when(dayOf(spiel.date), timeOf(spiel.time)),
        spiel.spielort === null ? null : { record: spiel.spielort.name },
        // A side fielding another club than the stored report names: its rows naming the old club's pupils have lost them.
        found.sides_changed.length === 0 ? null : SERVER_COPY.overview.spielbericht.sides_changed,
      ])}
      record={{ id: spiel.spiel_id, version: found.version, values: valuesOf(found) }}
      save={saveBericht}
      phase={spiel.saison_phase}
      elfmeterschiessenInGruppenphase={found.elfmeterschiessen_in_gruppenphase}
      sides={{ team1: sideOf("team1"), team2: sideOf("team2") }}
      kader={kaderOf(found)}
      rules={boxRulesOf(saveBericht)}
      eigentor={SERVER_COPY.saison.spiel.eigentor}
      {...(found.completed ? { closed: SERVER_COPY.refusalLine.saison_past } : { callout: TROUBLE })}
      {...((await isPublicSaison(saison)) ? { spielPage: ROUTES.spiel.path(saison, spiel.spiel_id) } : {})}
    />
  );
}

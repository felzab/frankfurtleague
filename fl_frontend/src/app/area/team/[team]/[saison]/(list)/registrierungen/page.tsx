import { KONTAKT_LINK } from "@/core/brand";
import { frontend_config } from "@/core/config";
import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { dayOf, formatDate } from "@/core/format";
import { registrierungLinkTo, ROUTES } from "@/core/routes";
import { getOpenRegistrierungen } from "@/features/registrierungen/queries";
import { requireTeamSeats, teamMetadata } from "@/features/roles/personGuards";
import { personName } from "@/features/spieler/spielerName";
import { ListPage } from "@/kit/ListPage";
import { CONFIRMED_CHIP, UNCONFIRMED_CHIP } from "@/kit/stateChips";
import { pageMetadata } from "@/shared/utils/metadata";

import { signatoryLock } from "../signatory";
import { RegistrierungTable } from "./RegistrierungTable";

import type { Copy } from "@/core/copy";
import type { FLOpenRegistrierung } from "@/core/generated/client/types";
import type { TeamSeat } from "@/features/roles/personGuards";
import type { TableHead } from "@/kit/Table";
import type { Metadata } from "next";
import type { Admission } from "./RegistrierungDialog";
import type { RegistrierungRow } from "./RegistrierungTable";

type Props = PageProps<"/area/team/[team]/[saison]/registrierungen">;

const WORDS = AREA_COPY.team.registrierung;

const address = ({ team, saison }: { team: string; saison: string }) => ROUTES.teamRegistrierungen.path(team, saison);

const registrierungenOf = (seat: TeamSeat) => getOpenRegistrierungen(seat.team_id, seat.saison_id);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return teamMetadata(params, address, registrierungenOf, async () => pageMetadata(ROUTES.teamRegistrierungen, address(await params)));
}

/** A missing confirmation, which the pupil can still give, is named before a full squad, which the team changes. */
function admissionOf(row: FLOpenRegistrierung, barred: Copy | undefined): Admission {
  if (barred !== undefined) return { kind: "barred", reason: barred };
  if (!row.admissible) return { kind: "locked", reason: COPY.shared.afterConfirmation };
  if (row.kader_full) return { kind: "locked", reason: COPY.kader.full };
  if (row.person?.deviates_from === true) return { kind: "asks", spieler_id: row.person.spieler_id, name: personName(row.person) };
  return { kind: "once", spieler_id: row.person?.spieler_id ?? null };
}

function rowOf(row: FLOpenRegistrierung, barred: Copy | undefined): RegistrierungRow {
  const name = personName(row);
  const notes = [
    ...(row.is_nachnominiert ? [COPY.shared.state.nominee] : []),
    // A person who differs may be another, so the dialog asks rather than the row says.
    ...(row.person?.deviates_from === false ? [WORDS.returning] : []),
    ...(row.in_kader ? [WORDS.inKader] : []),
    ...(row.nummer_double ? [COPY.kader.nummerDouble] : []),
  ];
  const line = notes.length === 0 ? undefined : COPY.shared.line(notes);
  const received = { record: formatDate(dayOf(row.submitted_at)) };
  return {
    id: row.registrierung_id,
    name: { record: name },
    chip: row.admissible ? CONFIRMED_CHIP : UNCONFIRMED_CHIP,
    ...(line === undefined ? {} : { line }),
    cells: { received },
    entry: {
      decided: { registrierung_id: row.registrierung_id },
      name,
      ...(line === undefined ? {} : { notes: line }),
      facts: [
        { label: COPY.kader.nummer, value: row.nummer === null ? COPY.shared.noValue : { record: row.nummer }, figures: true },
        { label: COPY.kader.position, value: row.position === null ? COPY.shared.noValue : { record: row.position } },
        { label: COPY.kader.stufe, value: row.stufe === null ? COPY.shared.noValue : { record: row.stufe } },
        { label: COPY.shared.facts.received, value: received, figures: true },
      ],
      admission: admissionOf(row, barred),
    },
  };
}

/** Every other fact and both acts stand in the row's dialog, so that a desktop name is never pressed thin by them. */
const HEAD: TableHead = {
  nameLabel: COPY.shared.name,
  state: { label: COPY.shared.facts.state },
  columns: [{ key: "received", label: COPY.shared.facts.received, hideOnPhone: true, width: "date" }],
};

const EMPTY = {
  kind: "none",
  sentence: COPY.shared.empty.nothingOpen,
  plural: ROUTES.teamRegistrierungen.title,
  glyph: "registrierungen",
} as const;

async function readRegistrierungen(params: Props["params"]) {
  const seats = await requireTeamSeats(params, address);
  return { ...(await registrierungenOf(seats[0])), barred: signatoryLock(seats) };
}

async function drawn(read: ReturnType<typeof readRegistrierungen>) {
  const { kader_room, invitation_token, registrierungen, barred } = await read;
  return {
    drawn: (
      <RegistrierungTable
        head={HEAD}
        rows={registrierungen.map((row) => rowOf(row, barred))}
        // Only the league makes a team's registration link.
        empty={kader_room.size === 0 && invitation_token === null ? { ...EMPTY, line: WORDS.linkFromLeague(KONTAKT_LINK) } : EMPTY}
      />
    ),
  };
}

export default function RegistrierungenPage({ params }: Props) {
  // One read for the count and the rows, so a missing seat is turned away once.
  const read = readRegistrierungen(params);
  return (
    <ListPage
      head={{ scope: "area", title: { route: "teamRegistrierungen" } }}
      count={read.then(({ kader_room }) => AREA_COPY.team.kaderCount(kader_room.size, kader_room.cap))}
      copy={read.then(({ invitation_token: token }) =>
        token === null ? null : { label: WORDS.copyLink, text: registrierungLinkTo(new URL(frontend_config.AUTH_URL).origin, token) },
      )}
      list={{
        kind: "table",
        search: { label: AREA_COPY.team.registrierung.search },
        head: HEAD,
        content: drawn(read),
      }}
    />
  );
}

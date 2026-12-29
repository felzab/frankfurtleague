import { ACCOUNT_ERASED, boundBy, catalogue, NONE, PRIVACY_NOTICE, SCHIEDSRICHTERSCHEIN, seatsText, textOf } from "../copy";
import { formatDate, formatInstant, formatList, formatNumber } from "../format";

import type { Copy, RecordText, Words } from "../copy";
import type { FLKontaktSeat } from "../generated/client/types";

const NEW_ADDRESS = "Die neue Adresse ";
const teamSaison = (team: Words, saison: Copy) => `${textOf(team)}, ${saison}`;

/** The words of a person's own Konto, at `/account`, and of the mailed pages acting on its address and its erasure. */
export const ACCOUNT_COPY = catalogue({
  address: {
    description: "Mit dieser Adresse meldest du dich an.",
    /** The pending change, around its new address, which the box sets semibold. */
    pending: {
      previous: (address: RecordText, until: string | null) =>
        [
          NEW_ADDRESS,
          address,
          until === null
            ? " wartet auf die Bestätigung deiner bisherigen Adresse."
            : ` wartet bis ${formatInstant(until)} auf die Bestätigung deiner bisherigen Adresse.`,
        ] as const,
      new: (address: RecordText, until: string | null) =>
        [
          NEW_ADDRESS,
          address,
          until === null ? " wartet auf ihre Bestätigung." : ` wartet bis ${formatInstant(until)} auf ihre Bestätigung.`,
        ] as const,
      /** Both addresses have confirmed and the wait runs. */
      waiting: (address: RecordText, moment: string) => [NEW_ADDRESS, address, ` gilt ab ${formatInstant(moment)}.`] as const,
    },
    /** The step the change waits on lapsed; the hourly pass ends it. */
    lapsed: "Die Änderung ist abgelaufen.",
    stop: "Änderung stoppen",
  },
  erasure: {
    // What outlives an erasure is the privacy notice's to list, never this sentence's.
    description: `Was bleibt, steht unter „${PRIVACY_NOTICE}“.`,
    consequence: "Den Link zum Löschen bekommst du per E-Mail.",
    done: ACCOUNT_ERASED,
  },
  passkeys: {
    /** Administrators alone see the box, and a passkey is their only way in, so the line asks for a second. */
    description: "Ein zweiter ersetzt einen verlorenen.",
    dates: (created: Date) => `Eingerichtet am ${formatDate(created)}`,
    /** The deletion's consequence, which the question words before the passkey touch. */
    endsDevices: "Geräte, die damit angemeldet sind, werden abgemeldet.",
    endsThisDevice: "Auch dieses Gerät wird abgemeldet.",
    /** The deletion's tooltip on an administrator's last passkey, their only way into the administration. */
    lastKeptLocked: "Letzter Passkey bleibt",
    /** A first passkey set up past the sign-in library's `freshAge`. */
    signInTooOld: "Deine Anmeldung liegt zu lange zurück.",
    /** A further passkey set up on an authenticator holding one of the person's already. */
    alreadyOnDevice: "Auf diesem Gerät hast du schon einen Passkey.",
  },
  devices: {
    title: "Geräte",
    description: (count: number) =>
      count === 1 ? "Du bist auf 1\u00A0Gerät angemeldet." : `Du bist auf ${boundBy(formatNumber(count), "Geräten")} angemeldet.`,
    allOthers: "Alle anderen",
  },
  photo: {
    /** Read before a withdrawal too, which deletes the photo, whichever of the website's two consents it ends. */
    description: "Mit beiden Einwilligungen für die Website, sonst gelöscht",
  },
  /** Each record an address holds, as Deine Einträge boxes it. */
  entries: {
    plural: "Einträge",
    /** What an entry box holds beyond its title: a noun phrase, so it takes no full stop. */
    description: {
      /** A person's own record, which the title names: a pupil's, a registration's, a referee's. */
      own: "Deine Angaben und was davon öffentlich ist",
      seat: "Deine Angaben im Team",
      /** A seat in an application, which stands for no team yet. */
      bewerbung: "Deine Angaben in der Bewerbung",
    },
    /** The notes on a consent choice that opens once an application is accepted, or once the team admits a registration. */
    afterZusage: "Erst nach Zusage",
    afterAdmission: "Erst nach Aufnahme",
    /** A referee's licence fact, its value the last valid day. */
    schein: SCHIEDSRICHTERSCHEIN,
    /** A referee's club fact where no club is theirs. */
    noTeam: NONE,
    teamSaison,
    /** A seat entry's fact where its seats store the person typed two ways, by the seats holding this one: „Telefon als Ansprechperson“. */
    seatFact: (label: Copy, seats: readonly FLKontaktSeat[]) => `${label} als ${seatsText(seats)}`,
    /** The deletion list's labels, each the person's part in the records it names. */
    spieler: "Als Spielerin oder Spieler",
    schiedsrichter: "Als Schiedsrichterin oder Schiedsrichter",
    /** The seats a contact person holds on one row, as one phrase in the seats' order: „Als Trainerin oder Trainer und Ansprechperson“. */
    seats: (seats: readonly FLKontaktSeat[]) => `Als ${seatsText(seats)}`,
    bewerbung: (saison: Copy) => `Bewerbung für die ${saison}`,
    /** A pupil's registration, by its team where the team still stands. */
    registrierung: (team: Words | null, saison: Copy) =>
      team === null ? `Registrierung für die ${saison}` : `Registrierung für ${teamSaison(team, saison)}`,
    /** One label's records, where an address holds several under it. */
    several: (records: readonly Words[]) => formatList(records.map(textOf)),
  },
});

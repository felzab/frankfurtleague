import { catalogue, KONTAKT_SEAT_LABEL, lineOf, seatsText, textOf } from "../copy";
import { formatNumber } from "../format";
import { COPY } from "./shared";

import type { Copy, TextLink, Words } from "../copy";
import type { FLCardColour, FLKontaktSeat, FLSonderereignis } from "../generated/client/types";

const LEAGUE_DECIDES = "Termin gilt, bis die Liga entscheidet";

/** The words a client component under `/area` reads, for a team's contact seats, a pupil and a referee. */
export const AREA_COPY = catalogue({
  spieler: {
    aufstellungPlace: { starts: "In der Startelf", bench: "Auf der Bank" },
  },

  /** Where a club's contact or a referee turns when a match goes wrong on its day: by their own WhatsApp choice. */
  spielTrouble: {
    title: "Probleme am Spieltag?",
    /** For a contact who allowed WhatsApp, whom the league adds to its groups by hand, so the code holds no link to one. */
    inSeatGroup: "Schreib in die WhatsApp-Gruppe deiner Gruppe.",
    /** The same for a referee, who officiates in every Gruppe. */
    inSchiedsrichterGroup: "Schreib in die WhatsApp-Gruppe der Liga.",
    /** Around the league's address, which the page sets as its link. */
    byMail: (league: TextLink<Words>) => ["Schreib an ", league, "."] as const,
  },

  team: {
    accountLine: (shorthand: Words, seats: readonly FLKontaktSeat[]) => lineOf([textOf(shorthand), seatsText(seats, KONTAKT_SEAT_LABEL)]),
    /** A team's proposal moves nothing until the league saves a date. */
    declineConsequence: `${LEAGUE_DECIDES}.`,
    /** A waiting proposal's line: the date and its line-up deadline hold until the league moves it. */
    leagueDecides: LEAGUE_DECIDES,
    /** A lapsed answer's line, whose row still holds „Zusagen“. */
    lateAgreement: "Zusage noch bis zum Anpfiff möglich",
    /** Why a match answer and an admission stay locked to the Trainer's seat alone: the two seats signing for the team act. */
    signatoriesOnly: `Nur für ${seatsText(["ansprechperson", "stellvertretung"])}`,
    /** The squad's rows the cap counts, against the cap. */
    kaderCount: (size: number, cap: number) => `${COPY.shared.kader} ${COPY.shared.ofTotal(size, cap)}`,
    /** A card's title, so without the full stop of `COPY.shared.empty.noneOne`. */
    noKader: "Noch kein Kader",

    registrierung: {
      search: COPY.shared.search(COPY.page.registrierungen),
      copyLink: "Registrierungslink kopieren",
      /** Around the league's address, which the page sets as its link. */
      linkFromLeague: (league: TextLink<Words>) => ["Den Registrierungslink schickt die Liga, erreichbar unter ", league, "."] as const,
      /** The registration's address is a stored person's, of the same name and birthdate. */
      returning: "War schon in der Liga",
      /** A live row of the squad carries the registration's name, which may be a namesake's. */
      inKader: "Name steht schon im Kader",
      declineConsequence: "Die Person kommt nicht in den Kader.",
      /** A contact seat is served no address, so the line names the person alone. */
      earlierEntry: (name: Words) => `Ein früherer Eintrag nennt ${textOf(name)}.`,
      admitAs: "Dieselbe Person, aufnehmen",
      otherPerson: "Andere Person, ablehnen",
    },
  },

  schiedsrichter: {
    /** The game the referee is booked onto, never the mail telling them of it. */
    einsatz: "Einsatz",
    /** Apart from the action log's entry of the same words. */
    reported: "Spielbericht eingetragen",

    spielbericht: {
      /** The played minute, and stoppage time after a plus. */
      minuteExample: "90+3",
      cards: "Karten",
      card: "Karte",
      colour: { gelb: "Gelb", gelb_rot: "Gelb-Rot", rot: "Rot" } satisfies Record<FLCardColour, string>,
      /** A goal's or a card's side as its column head: the player's own club, an own goal's too. */
      spielerTeam: "Team des Spielers",
      /** The choice, last in the list, for a goal or a card whose player nobody recognised. */
      notRecognised: "Nicht erkannt",
      /** The save's note in the place of „Gespeichert“. */
      withLeague: "Liegt der Liga vor",
      /** A goal's or a card's row, counting the rows from 1. */
      numbered: (noun: Copy, number: number) => `${noun} ${formatNumber(number)}`,
      /** The status card of a match called off or struck out, which takes no report. */
      befell: { ausgefallen: "Spiel ausgefallen", annulliert: "Spiel annulliert" } satisfies Partial<Record<FLSonderereignis, string>>,
    },
  },
});

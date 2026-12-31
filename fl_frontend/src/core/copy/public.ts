import { boundBy, catalogue, spieltagName } from "../copy";
import { formatNumber } from "../format";
import { COPY } from "./shared";

import type { RecordText, TextLink } from "../copy";
import type { FLKontaktSeat } from "../generated/client/types";

const SIGN_IN_WITH_PASSKEY = "Mit Passkey anmelden";
// Konto's set-up composes the same words, so one act reads one label on both pages.
const SET_UP_PASSKEY = COPY.shared.withObject(COPY.shared.passkey, "setUp");
const PASSKEY_REQUIRED = "Die Verwaltung ist erst mit einem Passkey erreichbar.";

/** The words of the public forms, the sign-in and the landing, which a visitor reads. */
export const PUBLIC_COPY = catalogue({
  bewerbung: {
    schoolNotListed: "Meine Schule ist nicht in der Liste",
    teamNameDescription: "Kurz, wie das Team genannt wird",
    stufengroesseDescription: "Wie viele im Abi-Jahrgang sind",
    /** Who may take a seat, which a school would else fill with a teacher. */
    pupilFrom: (age: number) => `Schülerin oder Schüler ab ${boundBy(formatNumber(age), "Jahren")}`,
    /** Each seat confirms for one person, which a shared inbox would let one person do for two. */
    ownAddress: "Die eigene Adresse der Person",
    /** Who coaches the team: somebody named here, one of the two named above it, or nobody yet. */
    trainer: {
      label: "Wer trainiert das Team?",
      another: "Eine weitere Person",
      ansprechperson: "Die Ansprechperson",
      stellvertretung: "Die Stellvertretung",
      none: "Noch niemand",
    },
    /** Under a seat's name: what whoever is named there takes on, which the form's sender may not know. */
    seatDuty: {
      ansprechperson: "Unterschreibt den Vertrag, sagt Spiele zu und nimmt Spielerinnen und Spieler auf.",
      stellvertretung: "Unterschreibt mit und hat dieselben Aufgaben wie die Ansprechperson.",
      trainer: "Bekommt die E-Mails des Teams und kann seine Aufstellungen eintragen.",
    } satisfies Record<FLKontaktSeat, string>,
    /** A promise the form makes, which the privacy record states. */
    addressPublic: "Steht nach der Zusage öffentlich auf der Teamseite",
    trikotSetDescription: "Anzahl und Farbe",
    goodSpielerDescription: "Aktive Vereinsspielerinnen und -spieler",
    wunschgegnerDescription: `Für den ${spieltagName(1)}`,
    /** The sentence above the submit, around the privacy notice's link. */
    notice: (link: TextLink) => ["Jede Kontaktperson bestätigt ihren Eintrag per E-Mail, mehr unter ", link, "."] as const,
  },

  registrierung: {
    box: "Deine Angaben",
    /** Under the address: one address signs one person in, and joins a returning pupil's seasons only where it is the one the league knows. */
    ownAddress: "Deine eigene, in jeder Saison dieselbe",
    /** The number box's label, the shirt's own word, which a pupil reads where the squad's lists say „Nummer“. */
    nummer: "Trikotnummer",
    /** The box the form requires ticked, the agreement's acceptance of its Anlage 1 on registering. */
    spielordnung: `Ich akzeptiere die ${COPY.page.spielordnung}.`,
    notice: (link: TextLink) => ["Du bestätigst deine Registrierung per E-Mail, mehr unter ", link, "."] as const,
  },

  report: {
    addressDescription: "Für unsere Antwort",
    goodFaith: (link: TextLink) => ["Meine Angaben sind nach bestem Wissen richtig und vollständig. Mehr unter ", link, "."] as const,
  },

  signIn: {
    sendCode: "Code senden",
    or: "oder",
    withPasskey: SIGN_IN_WITH_PASSKEY,

    /** One sentence for every address, so the code view says nothing about who holds an account. */
    inbox: "Prüfe dein Postfach",
    codeOnItsWay: (address: RecordText) => ["Falls zu ", address, " ein Konto gehört, ist ein Anmeldecode unterwegs."] as const,
    /** The six boxes' accessible name: no label stands above them. */
    code: "Code aus der E-Mail",
    otherAddress: "Andere E-Mail-Adresse verwenden",

    /** The passkey step's card: its button repeats its title, as Konto's set-up names the same act. */
    passkey: {
      setUp: { title: SET_UP_PASSKEY, sentence: PASSKEY_REQUIRED, button: SET_UP_PASSKEY },
      signIn: { title: SIGN_IN_WITH_PASSKEY, sentence: PASSKEY_REQUIRED, button: SIGN_IN_WITH_PASSKEY },
    },

    /** A barred address and one holding no record meet one sentence, so nobody can probe the ban list. */
    refusal: {
      codeWrong: "Falsch oder nicht mehr gültig",
      /** The code itself is used up, so waiting helps nobody. */
      codeSpent: "Zu viele Versuche. Fordere einen neuen Code an.",
      noRecord: "Mit dieser Adresse ist keine Anmeldung möglich.",
    },
  },

  /** The landing's words a client component reads: the countdown's units, each by its figure. */
  landing: {
    saison: {
      days: (count: number) => (count === 1 ? "Tag" : "Tage"),
      hours: (count: number) => (count === 1 ? "Stunde" : "Stunden"),
      minutes: (count: number) => (count === 1 ? "Minute" : "Minuten"),
    },
  },
});

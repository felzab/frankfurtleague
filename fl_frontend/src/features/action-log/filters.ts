import { createHash } from "node:crypto";

import { parseDate } from "@internationalized/date";

import { now } from "@/core/clock";
import { LINE_SEPARATOR, textOf } from "@/core/copy";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { ERASED_ACTOR_MARKER } from "@/core/erasedActor";
import { dayIn } from "@/core/format";
import { ownKeyOf } from "@/core/ownKeyOf";

import type { Copy, Words } from "@/core/copy";
import type { FLAction, FLActionLogFilterPayload, FLActionType, FLActorRole, FLErasedActorMarker } from "@/core/generated/client/types";
import type { Option } from "@/kit/OptionList";

const WORDS = ADMIN_COPY.actionLog;

/** What „Art“ offers, in the rail's order. */
const TYPES = {
  saison: COPY.page.adminSaisons,
  spiel: COPY.page.spiele,
  spielort: COPY.page.adminSpielorte,
  schiedsrichter: COPY.shared.schiedsrichter,
  bewerbung: COPY.page.adminBewerbungen,
  team: COPY.page.teams,
  spieler: COPY.shared.spieler,
  registrierung: COPY.page.registrierungen,
  grant: COPY.page.adminAdministrators,
  ban: COPY.page.adminBanList,
  report: COPY.page.adminReports,
  erasure: COPY.page.adminErasures,
  address_change: COPY.page.adminAddressChanges,
} satisfies Partial<Record<FLActionType, Copy>>;

export type ActionTypeChoice = keyof typeof TYPES;

/** A whole record, so that a category the API adds fails `tsc` here rather than falling out of every option. */
const CHOICE_OF: Record<FLActionType, ActionTypeChoice> = {
  saison: "saison",
  spieltag: "spiel",
  spiel: "spiel",
  spielbestaetigung: "spiel",
  spielbericht: "spiel",
  aufstellung: "spiel",
  team: "team",
  bewerbung: "bewerbung",
  registrierung: "registrierung",
  spieler: "spieler",
  schiedsrichter: "schiedsrichter",
  spielort: "spielort",
  grant: "grant",
  ban: "ban",
  report: "report",
  address_change: "address_change",
  erasure: "erasure",
  retention: "erasure",
};

export const TYPE_CHOICES = Object.keys(TYPES) as [ActionTypeChoice, ...ActionTypeChoice[]];

export const TYPE_OPTIONS = TYPE_CHOICES.map((id) => ({ id, label: TYPES[id] }));

const PERIODS = {
  "7-days": { label: WORDS.time.days(7), span: { days: 7 } },
  "30-days": { label: WORDS.time.days(30), span: { days: 30 } },
};

export type PeriodChoice = keyof typeof PERIODS;

export const PERIOD_CHOICES = Object.keys(PERIODS) as [PeriodChoice, ...PeriodChoice[]];

export const PERIOD_OPTIONS = PERIOD_CHOICES.map((id) => ({ id, label: PERIODS[id].label }));

const ROLE_WORDS = {
  kontakt: WORDS.actor.kontaktpersonNoTeam,
  schiedsrichter: COPY.shared.schiedsrichter,
  system: WORDS.automatic,
  person: ADMIN_COPY.spieler.person,
  [ERASED_ACTOR_MARKER]: ADMIN_COPY.erasedActor,
} satisfies Record<FLActorRole | FLErasedActorMarker, Copy>;

export const actorWords = (by: string): Words => (ownKeyOf(ROLE_WORDS, by) ? ROLE_WORDS[by] : { record: by });

/**
 * Opaque, since it stands in the URL the edge's and Cloudflare's logs keep, and a digest rather than a position, so a
 * shared link goes on naming the same actor as the log grows.
 */
const optionId = (by: string) => createHash("sha256").update(by).digest("hex").slice(0, 16);

export function byOptions(held: readonly string[]): readonly Option[] {
  return held
    .map((by) => ({ id: optionId(by), label: actorWords(by) }))
    .sort(({ label: one }, { label: other }) => textOf(one).localeCompare(textOf(other), "de"));
}

export const byOf = (held: readonly string[], id: string | null) => held.find((by) => optionId(by) === id) ?? null;

const folded = (text: string) => text.trim().replaceAll(/\s+/gu, " ").toLocaleLowerCase("de");

/** The acts whose word on a row holds the text, `null` where none does. */
function actionsNamed(text: string): FLAction[] | null {
  const searched = folded(text);
  if (searched === "") return null;
  const actions = (Object.keys(WORDS.action) as FLAction[]).filter((action) => folded(WORDS.action[action]).includes(searched));
  return actions.length === 0 ? null : actions;
}

/**
 * A part worded as a row words a season or a fixture filters on the id or the number the row stores, and the rest also
 * finds the acts it names, since the store holds no German; a search naming no season and no fixture is sent whole.
 */
export function searchParams(typed: string | null | undefined): Pick<FLActionLogFilterPayload, "q" | "q_actions" | "saison_id" | "spiel_nr"> {
  let saison_id: string | null = null;
  let spiel_nr: number | null = null;
  const free: string[] = [];
  for (const part of (typed ?? "").split(LINE_SEPARATOR.trim())) {
    // The candidate is the part's last word, read back through the catalogue's own wording of it.
    const last = part.trim().split(/\s+/u).at(-1) ?? "";
    const number = Number(last);
    if (saison_id === null && last !== "" && folded(part) === folded(COPY.shared.saisonName(last))) saison_id = last;
    else if (spiel_nr === null && Number.isSafeInteger(number) && number > 0 && folded(part) === folded(COPY.spielplan.number(number)))
      spiel_nr = number;
    else if (part.trim() !== "") free.push(part.trim());
  }

  const rest = saison_id === null && spiel_nr === null ? (typed ?? "") : free.join(LINE_SEPARATOR);
  return { q: rest === "" ? null : rest, q_actions: actionsNamed(rest), saison_id, spiel_nr };
}

export type ChosenFilters = { by?: string | null; type?: ActionTypeChoice | null; time?: PeriodChoice | null };

/**
 * The filters as the read asks them: one „Art“ may stand for several categories, and a preset is the German
 * day it reaches back to, counted from the day it is read.
 */
export function logParams({ by = null, type = null, time = null }: ChosenFilters): FLActionLogFilterPayload {
  return {
    by,
    type: type === null ? null : (Object.keys(CHOICE_OF) as FLActionType[]).filter((category) => CHOICE_OF[category] === type),
    from_day: time === null ? null : parseDate(dayIn(now())).subtract(PERIODS[time].span).toString(),
  };
}

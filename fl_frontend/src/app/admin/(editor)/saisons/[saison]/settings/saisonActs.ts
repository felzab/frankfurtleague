"use server";

import { z } from "zod";

import { action, PAGE_HOLDER } from "@/core/action";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import {
  saisonsActivateSaison,
  saisonsDeleteSpielplan,
  saisonsPostInvitationsMail,
  saisonsPostSpielplan,
  saisonsSwapGruppen,
  teamsReplaceSaisonTeam,
} from "@/core/generated/client/sdk";
import {
  SaisonsSwapGruppenBody,
  SaisonsSwapGruppenParams,
  TeamsReplaceSaisonTeamBody,
  TeamsReplaceSaisonTeamParams,
} from "@/core/generated/zod/inputs";
import { SERVER_COPY } from "@/core/serverCopy";
import { TicketsNotCancelledError, undrawWithTickets } from "@/core/tickets/announce";

const SAISON = { saison_id: SaisonsSwapGruppenParams.shape.saison_id };

const OfSaison = z.object(SAISON);

const TouchedOfSaison = z.object({ ...SAISON, ...PAGE_HOLDER });

export const drawSpielplan = action({
  lane: "admin",
  name: "drawSpielplan",
  input: OfSaison,
  run: async ({ saison_id }) => {
    await saisonsPostSpielplan(saison_id);
    return { ok: true, value: undefined };
  },
});

export const deleteSpielplan = action({
  lane: "admin",
  name: "deleteSpielplan",
  passkey: true,
  input: TouchedOfSaison,
  run: async ({ saison_id }) => {
    try {
      await undrawWithTickets(saison_id, async () => {
        await saisonsDeleteSpielplan(saison_id);
      });
    } catch (error) {
      if (error instanceof TicketsNotCancelledError) return { ok: false, reason: SERVER_COPY.tickets.notCancelled };
      throw error;
    }
    return { ok: true, value: undefined };
  },
});

export const activateSaison = action({
  lane: "admin",
  name: "activateSaison",
  passkey: true,
  input: TouchedOfSaison,
  run: async ({ saison_id }) => {
    await saisonsActivateSaison(saison_id);
    return { ok: true, value: undefined };
  },
});

/** Exchanges two clubs' groups, every group match of either rewritten in the same write. */
export const swapGruppen = action({
  lane: "admin",
  name: "swapGruppen",
  input: SaisonsSwapGruppenBody.extend(SAISON),
  run: async ({ saison_id, ...pair }) => {
    await saisonsSwapGruppen(saison_id, pair);
    return { ok: true, value: undefined };
  },
});

const BODY = TeamsReplaceSaisonTeamBody.shape;
const BEWERBUNG_ARRIVAL = BODY.bewerbung.unwrap().options[0].shape;

/** Hands a club's place to a club of the league, or to a complete application's school, which the write accepts. */
export const replaceTeam = action({
  lane: "admin",
  name: "replaceTeam",
  input: z.object({
    ...SAISON,
    team_id: TeamsReplaceSaisonTeamParams.shape.team_id,
    incoming_team_id: BODY.incoming_team_id,
    bewerbung_id: BEWERBUNG_ARRIVAL.id.optional(),
    version: BEWERBUNG_ARRIVAL.version.optional(),
    // A new school's code, which only its application's arrival shows a box for.
    shorthand: BEWERBUNG_ARRIVAL.shorthand,
    trikot_farbe: BEWERBUNG_ARRIVAL.trikot_farbe.optional(),
  }),
  boxes: ["shorthand"],
  examples: { shorthand: COPY.team.shorthandExample },
  run: async ({ saison_id, team_id, incoming_team_id, bewerbung_id, version, shorthand, trikot_farbe }) => {
    const bewerbung =
      bewerbung_id === undefined || version === undefined
        ? null
        : { id: bewerbung_id, version, shorthand: shorthand ?? null, trikot_farbe: trikot_farbe ?? null };
    await teamsReplaceSaisonTeam(team_id, saison_id, { incoming_team_id: incoming_team_id ?? null, bewerbung });
    return { ok: true, value: undefined };
  },
});

export const sendInvitations = action({
  lane: "admin",
  name: "sendInvitations",
  input: OfSaison,
  run: async ({ saison_id }) => {
    const { mailed } = await saisonsPostInvitationsMail(saison_id);
    // The teams the press owed a mail to, which the rows then show as sent.
    return { ok: true, value: undefined, note: ADMIN_COPY.saison.sentTo(mailed) };
  },
});

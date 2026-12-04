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
import { mailToFacts } from "@/core/mailToFacts";
import { getAdminSaison } from "@/features/saisons/queries";

import type { LaneAnswer } from "@/core/action";
import type { FLSpielRecipientsResponse } from "@/core/generated/client/types";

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
    await saisonsDeleteSpielplan(saison_id);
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

/** The token of the question the person confirmed, naming whom it showed the act mailing. */
const CONFIRMED = { confirm: z.string().optional() };

/** The „E-Mail an“ fact of the parties a dry run names, and the token a confirmed press carries for exactly those. */
function mailedBy(report: FLSpielRecipientsResponse | void) {
  const facts = mailToFacts((report?.recipients ?? []).map(({ name }) => name));
  return { facts, token: JSON.stringify(facts) };
}

/**
 * Exchanges two clubs' groups, every group match of either rewritten in the same write, asking first only where its dry
 * run names someone the rewritten fixtures mail.
 */
export const swapGruppen = action({
  lane: "admin",
  name: "swapGruppen",
  input: SaisonsSwapGruppenBody.extend({ ...SAISON, ...CONFIRMED }),
  run: async ({ saison_id, confirm, ...pair }): Promise<LaneAnswer<undefined>> => {
    const { facts, token } = mailedBy(await saisonsSwapGruppen(saison_id, pair, { dry_run: true }));
    if (facts.length > 0 && confirm !== token) return { ok: false, ask: { subject: ADMIN_COPY.saison.gruppen, facts, confirm: token } };
    await saisonsSwapGruppen(saison_id, pair);
    return { ok: true, value: undefined };
  },
});

/** Asks every time, naming the two clubs and the group, and whom the moved fixtures mail where its dry run names anyone. */
export const replaceTeam = action({
  lane: "admin",
  name: "replaceTeam",
  input: TeamsReplaceSaisonTeamBody.extend({ ...SAISON, team_id: TeamsReplaceSaisonTeamParams.shape.team_id, ...CONFIRMED }),
  run: async ({ saison_id, team_id, incoming_team_id, confirm }): Promise<LaneAnswer<undefined>> => {
    const body = { incoming_team_id };
    const { facts, token } = mailedBy(await teamsReplaceSaisonTeam(team_id, saison_id, body, { dry_run: true }));
    if (confirm !== token) {
      const read = await getAdminSaison(saison_id);
      const leaving = read?.teams.find((team) => team.team_id === team_id);
      const arriving = read?.incoming_teams.find((team) => team.id === incoming_team_id);
      if (leaving === undefined || arriving === undefined) return { ok: false, reason: COPY.shared.failure.stale };
      const consequence = ADMIN_COPY.saison.replaceConsequence({ record: arriving.name }, { record: leaving.name }, leaving.gruppe);
      return { ok: false, ask: { subject: COPY.shared.facts.team, consequence, facts, confirm: token } };
    }
    await teamsReplaceSaisonTeam(team_id, saison_id, body);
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

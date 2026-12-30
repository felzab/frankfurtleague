"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { ADMIN_COPY } from "@/core/copy/admin";
import { teamsDeleteInvitation, teamsPostInvitation, teamsPostInvitationMail } from "@/core/generated/client/sdk";
import { TeamsPostInvitationMailBody, TeamsPostInvitationParams } from "@/core/generated/zod/inputs";

const Key = z.object(TeamsPostInvitationParams.shape);

/** Voids any live link too. */
export const mintInvitation = action({
  lane: "admin",
  name: "mintInvitation",
  input: Key,
  run: async ({ team_id, saison_id }) => {
    await teamsPostInvitation(team_id, saison_id);
    return { ok: true, value: undefined };
  },
});

/** A press reaching no confirmed seat sends nothing and says so. */
export const mailInvitation = action({
  lane: "admin",
  name: "mailInvitation",
  input: Key.extend(TeamsPostInvitationMailBody.shape),
  run: async ({ team_id, saison_id, invitation_id }) => {
    const { mailed } = await teamsPostInvitationMail(team_id, saison_id, { invitation_id });
    return mailed === 0 ? { ok: false, reason: ADMIN_COPY.saison.noConfirmedAddress } : { ok: true, value: undefined };
  },
});

export const revokeInvitation = action({
  lane: "admin",
  name: "revokeInvitation",
  input: Key,
  run: async ({ team_id, saison_id }) => {
    await teamsDeleteInvitation(team_id, saison_id);
    return { ok: true, value: undefined };
  },
});

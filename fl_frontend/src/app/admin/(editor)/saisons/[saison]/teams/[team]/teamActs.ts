"use server";

import { z } from "zod";

import { action, blankIsNull, numberBox, PAGE_HOLDER } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import {
  spielerPostSpielerRelease,
  teamsDeleteTeam,
  teamsPutAustritt,
  teamsPutKontaktSeat,
  teamsReactivateTeam,
  teamsResendKontaktConfirmation,
} from "@/core/generated/client/sdk";
import {
  SpielerPostSpielerReleaseParams,
  TeamsDeleteTeamParams,
  TeamsPutAustrittBody,
  TeamsPutAustrittParams,
  TeamsPutKontaktSeatBody,
  TeamsPutKontaktSeatParams,
  TeamsReactivateTeamParams,
  TeamsResendKontaktConfirmationParams,
} from "@/core/generated/zod/inputs";
import { sweepBehindTheResponse } from "@/features/spielbestaetigungen/sweep";

/**
 * The page closes the act while a running or planned season holds the club, so the backend's refusal meets only a page
 * read before an entry.
 */
export const retireTeam = action({
  lane: "admin",
  name: "retireTeam",
  input: z.object({ id: TeamsDeleteTeamParams.shape.team_id }),
  run: async ({ id }) => {
    await teamsDeleteTeam(id);
    return { ok: true, value: undefined };
  },
});

export const reactivateTeam = action({
  lane: "admin",
  name: "reactivateTeam",
  input: z.object({ id: TeamsReactivateTeamParams.shape.team_id }),
  run: async ({ id }) => {
    await teamsReactivateTeam(id);
    return { ok: true, value: undefined };
  },
});

/** A day before the season's start is refused on its box, though the dialog's field holds that floor itself. */
export const recordAustritt = action({
  lane: "admin",
  name: "recordAustritt",
  input: TeamsPutAustrittBody.extend({ ...TeamsPutAustrittParams.shape, version: numberBox(TeamsPutAustrittBody.shape.version) }),
  boxes: ["date"],
  run: async ({ team_id, saison_id, ...austritt }) => {
    await teamsPutAustritt(team_id, saison_id, austritt);
    // A match the club leaves may be today's, whose referee must hear of it before the kick-off.
    sweepBehindTheResponse();
    return { ok: true, value: undefined };
  },
});

/**
 * A seat taking another person mails them a fresh link, which the toast names; the dry run refuses an address or a
 * number another seat's person holds on its box, before the touch.
 */
export const writeSeat = action({
  lane: "admin",
  passkey: true,
  dryRun: true,
  name: "writeSeat",
  input: z.object({
    ...TeamsPutKontaktSeatParams.shape,
    first_name: TeamsPutKontaktSeatBody.shape.first_name,
    last_name: TeamsPutKontaktSeatBody.shape.last_name,
    email: TeamsPutKontaktSeatBody.shape.email,
    phone: TeamsPutKontaktSeatBody.shape.phone,
    trainer_is_also: blankIsNull(TeamsPutKontaktSeatBody.shape.trainer_is_also),
    version: numberBox(TeamsPutKontaktSeatBody.shape.version),
    ...PAGE_HOLDER,
  }),
  boxes: ["first_name", "last_name", "email", "phone"],
  examples: {
    first_name: COPY.shared.field.exampleFirstName,
    last_name: COPY.shared.field.exampleLastName,
  },
  // The holder is the touch's to judge, and no field of the seat's body.
  run: async ({ team_id, saison_id, seat, holder: _holder, ...person }, { dryRun }) => {
    const written = await teamsPutKontaktSeat(team_id, saison_id, seat, person, { dry_run: dryRun });
    // A passing dry run answers 204, which the client reads as no body: nothing was written to name.
    if (!written || written.email === null) return { ok: true, value: undefined };
    return { ok: true, value: undefined, note: COPY.shared.toast.sentTo(written.email) };
  },
});

export const sendSeatLink = action({
  lane: "admin",
  name: "sendSeatLink",
  input: z.object(TeamsResendKontaktConfirmationParams.shape),
  run: async ({ team_id, saison_id, seat }) => {
    await teamsResendKontaktConfirmation(team_id, saison_id, seat);
    return { ok: true, value: undefined };
  },
});

export const releaseSpieler = action({
  lane: "admin",
  name: "releaseSpieler",
  input: z.object(SpielerPostSpielerReleaseParams.shape),
  run: async ({ spieler_id, saison_id }) => {
    await spielerPostSpielerRelease(spieler_id, saison_id);
    return { ok: true, value: undefined };
  },
});

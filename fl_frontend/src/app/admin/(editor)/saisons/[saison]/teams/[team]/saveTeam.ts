"use server";

import { z } from "zod";

import { action, blankIsNull } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { teamsPatchTeamSaison } from "@/core/generated/client/sdk";
import { TeamsPatchTeamSaisonBody, TeamsPatchTeamSaisonParams } from "@/core/generated/zod/inputs";
import { getTeamSaisonAdmin } from "@/features/teams/queries";

import { valuesOf } from "./teamValues";

import type { LaneAnswer } from "@/core/action";

const { shape } = TeamsPatchTeamSaisonBody;
const address = shape.address.shape;

const SaveTeam = z.object({
  id: TeamsPatchTeamSaisonParams.shape.team_id,
  saison_id: TeamsPatchTeamSaisonParams.shape.saison_id,
  // The sum the editor read, of the club's count and its row's.
  version: shape.version,
  changes: z
    .object({
      name: shape.name,
      shorthand: shape.shorthand,
      full_name: shape.full_name,
      schulform: blankIsNull(shape.schulform),
      website_url: blankIsNull(shape.website_url),
      description: shape.description,
      street: address.street,
      house_number: address.house_number,
      postcode: address.postcode,
      district: address.district,
      city: address.city,
      gruppe: blankIsNull(shape.gruppe),
      trikot_farbe: blankIsNull(shape.trikot_farbe),
    })
    .partial(),
});

/** Every field left alone is read again and sent as stored, since the write replaces the club and its row whole. */
export const saveTeam = action({
  lane: "admin",
  name: "saveTeam",
  input: SaveTeam,
  examples: {
    "changes.shorthand": COPY.team.shorthandExample,
    "changes.postcode": COPY.shared.address.postcodeExample,
    "changes.house_number": COPY.shared.address.houseNumberExample,
  },
  run: async ({ id, saison_id, version, changes }): Promise<LaneAnswer<number>> => {
    const read = await getTeamSaisonAdmin(id, saison_id);
    if (read === null) return { ok: false, reason: COPY.shared.failure.stale };

    const { team, membership } = read;
    const { schulform, website_url, trikot_farbe, gruppe, ...text } = changes;
    // The backend saves a club without a row alone, so a group or colour typed before the row went would be dropped in silence.
    if (membership === null && (gruppe !== undefined || trikot_farbe !== undefined)) return { ok: false, reason: COPY.shared.failure.stale };
    const { name, shorthand, full_name, description, street, house_number, postcode, district, city } = {
      ...valuesOf(team, membership),
      ...text,
    };
    const written = await teamsPatchTeamSaison(id, saison_id, {
      name,
      shorthand,
      full_name,
      description,
      schulform: schulform === undefined ? team.schulform : schulform,
      website_url: website_url === undefined ? team.website_url : website_url,
      address: { street, house_number, postcode, district, city },
      // Null only without a row, since a null group beside one leaves its colour unwritten too.
      gruppe: gruppe ?? membership?.gruppe ?? null,
      trikot_farbe: trikot_farbe === undefined ? (membership?.trikot_farbe ?? null) : trikot_farbe,
      version,
    });
    return { ok: true, value: written.version };
  },
});

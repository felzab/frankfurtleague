"use server";

import { z } from "zod";

import { action, blankIsNull } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { teamsPostTeam } from "@/core/generated/client/sdk";
import { TeamsPostTeamBody } from "@/core/generated/zod/inputs";

const { shape } = TeamsPostTeamBody;
const address = shape.address.shape;

const CreateTeamForm = z.object({
  name: shape.name,
  shorthand: shape.shorthand,
  full_name: shape.full_name,
  schulform: blankIsNull(shape.schulform),
  website_url: blankIsNull(shape.website_url),
  street: address.street,
  house_number: address.house_number,
  postcode: address.postcode,
  district: address.district,
  city: address.city,
});

/** Creates a club entered into no season, its description left for its editor. */
export const createTeam = action({
  lane: "admin",
  name: "createTeam",
  input: CreateTeamForm,
  boxes: ["shorthand"],
  examples: {
    shorthand: COPY.team.shorthandExample,
    postcode: COPY.shared.address.postcodeExample,
    house_number: COPY.shared.address.houseNumberExample,
  },
  run: async ({ name, shorthand, full_name, schulform, website_url, ...address }) => {
    await teamsPostTeam({ name, shorthand, full_name, schulform, website_url, description: "", address });
    return { ok: true, value: undefined };
  },
});

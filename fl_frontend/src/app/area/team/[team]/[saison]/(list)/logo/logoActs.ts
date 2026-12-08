"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { photosDeleteLogo, photosPutLogo } from "@/core/generated/client/sdk";
import { PhotosDeleteLogoParams, PhotosPutLogoParams } from "@/core/generated/zod/inputs";

export const uploadLogo = action({
  lane: "person",
  claim: "record",
  name: "uploadLogo",
  input: z.object({ ...PhotosPutLogoParams.shape, picture: z.file() }),
  run: async ({ team_id, saison_id, picture }) => {
    await photosPutLogo(team_id, saison_id, picture);
    return { ok: true, value: undefined };
  },
});

export const removeLogo = action({
  lane: "person",
  claim: "record",
  name: "removeLogo",
  input: z.object(PhotosDeleteLogoParams.shape),
  run: async ({ team_id, saison_id }) => {
    await photosDeleteLogo(team_id, saison_id);
    return { ok: true, value: undefined };
  },
});

"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { photosPostSpielPhoto } from "@/core/generated/client/sdk";
import { PhotosPostSpielPhotoParams } from "@/core/generated/zod/inputs";

export const uploadPhoto = action({
  lane: "admin",
  name: "uploadPhoto",
  input: PhotosPostSpielPhotoParams.extend({ picture: z.file() }),
  run: async ({ spiel_id, picture }) => {
    await photosPostSpielPhoto(spiel_id, picture);
    return { ok: true, value: undefined };
  },
});

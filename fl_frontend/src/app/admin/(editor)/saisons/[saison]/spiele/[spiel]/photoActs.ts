"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { photosPostPhotoRemoval, photosPostSpielPhoto } from "@/core/generated/client/sdk";
import { PhotosPostPhotoRemovalParams, PhotosPostSpielPhotoParams } from "@/core/generated/zod/inputs";

export const uploadPhoto = action({
  lane: "admin",
  name: "uploadPhoto",
  input: PhotosPostSpielPhotoParams.extend({ picture: z.file() }),
  run: async ({ spiel_id, picture }) => {
    await photosPostSpielPhoto(spiel_id, picture);
    return { ok: true, value: undefined };
  },
});

/** Any reason serves, since a match picture's removal tells nobody one. */
export const removePhoto = action({
  lane: "admin",
  name: "removePhoto",
  input: PhotosPostPhotoRemovalParams,
  run: async ({ photo_id }) => {
    await photosPostPhotoRemoval(photo_id, { reason: "other" });
    return { ok: true, value: undefined };
  },
});

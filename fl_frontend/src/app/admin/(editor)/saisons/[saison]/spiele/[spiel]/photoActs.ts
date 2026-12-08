"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { photosDeleteSpielPhoto, photosPostSpielPhoto } from "@/core/generated/client/sdk";
import { PhotosDeleteSpielPhotoParams, PhotosPostSpielPhotoParams } from "@/core/generated/zod/inputs";

export const uploadPhoto = action({
  lane: "admin",
  name: "uploadPhoto",
  input: PhotosPostSpielPhotoParams.extend({ picture: z.file() }),
  run: async ({ spiel_id, picture }) => {
    await photosPostSpielPhoto(spiel_id, picture);
    return { ok: true, value: undefined };
  },
});

export const removePhoto = action({
  lane: "admin",
  name: "removePhoto",
  input: PhotosDeleteSpielPhotoParams,
  run: async ({ photo_id }) => {
    await photosDeleteSpielPhoto(photo_id);
    return { ok: true, value: undefined };
  },
});

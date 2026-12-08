"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { photosPostPhotoRemoval } from "@/core/generated/client/sdk";
import { PhotosPostPhotoRemovalBody, PhotosPostPhotoRemovalParams } from "@/core/generated/zod/inputs";

/** Decides the report a removed picture carries; a picture already gone answers 404, which reads as a stale page. */
export const removePicture = action({
  lane: "admin",
  name: "removePicture",
  input: z.object({ photo_id: PhotosPostPhotoRemovalParams.shape.photo_id, reason: PhotosPostPhotoRemovalBody.shape.reason }),
  run: async ({ photo_id, reason }) => {
    await photosPostPhotoRemoval(photo_id, { reason });
    return { ok: true, value: undefined };
  },
});

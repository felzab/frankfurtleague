"use server";

import { action } from "@/core/action";
import { photosPostReportDecline } from "@/core/generated/client/sdk";
import { PhotosPostReportDeclineParams } from "@/core/generated/zod/inputs";

/** A report another administrator decided first answers 404, which the builder words as a stale page. */
export const declineReport = action({
  lane: "admin",
  name: "declineReport",
  input: PhotosPostReportDeclineParams,
  run: async ({ photo_id }) => {
    await photosPostReportDecline(photo_id);
    return { ok: true, value: undefined };
  },
});

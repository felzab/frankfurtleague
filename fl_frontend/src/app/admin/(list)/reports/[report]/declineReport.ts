"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { photosPostReportDecline } from "@/core/generated/client/sdk";
import { PhotosPostReportDeclineBody, PhotosPostReportDeclineParams } from "@/core/generated/zod/inputs";

/** A report another administrator decided first answers 404, which the builder words as a stale page. */
export const declineReport = action({
  lane: "admin",
  name: "declineReport",
  input: z.object({ ...PhotosPostReportDeclineParams.shape, ...PhotosPostReportDeclineBody.shape }),
  run: async ({ photo_id, newest }) => {
    await photosPostReportDecline(photo_id, { newest });
    return { ok: true, value: undefined };
  },
});

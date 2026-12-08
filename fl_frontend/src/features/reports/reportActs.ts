"use server";

import { z } from "zod";

import { action, blankIsNull } from "@/core/action";
import { photosPostReport } from "@/core/generated/client/sdk";
import { PhotosPostReportBody, PhotosPostReportParams } from "@/core/generated/zod/inputs";

const { reason, note, email } = PhotosPostReportBody.shape;

export const reportPicture = action({
  lane: "public",
  // It hides the picture at once and mails the address its sender types, so the bot check answers first.
  botCheck: true,
  name: "reportPicture",
  input: z.object({ photo_id: PhotosPostReportParams.shape.photo_id, reason, note: blankIsNull(note), email: blankIsNull(email) }),
  boxes: ["email"],
  run: async ({ photo_id, ...report }) => {
    await photosPostReport(photo_id, report);
    return { ok: true, value: undefined };
  },
});

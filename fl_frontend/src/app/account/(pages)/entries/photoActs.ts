"use server";

import { z } from "zod";

import { action, PAGE_HOLDER } from "@/core/action";
import { photosDeleteOwnPhoto, photosPutOwnPhoto } from "@/core/generated/client/sdk";

export const uploadPhoto = action({
  lane: "person",
  claim: "account",
  name: "uploadPhoto",
  // Judged by the backend alone, which re-encodes it: the contract publishes no schema of a JPEG body.
  input: z.object({ picture: z.file(), ...PAGE_HOLDER }),
  run: async ({ picture }) => {
    await photosPutOwnPhoto(picture);
    return { ok: true, value: undefined };
  },
});

export const removePhoto = action({
  lane: "person",
  claim: "account",
  name: "removePhoto",
  input: z.object(PAGE_HOLDER),
  run: async () => {
    await photosDeleteOwnPhoto();
    return { ok: true, value: undefined };
  },
});

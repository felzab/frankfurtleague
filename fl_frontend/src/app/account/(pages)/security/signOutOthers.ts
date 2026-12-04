"use server";

import { refresh } from "next/cache";

import { z } from "zod";

import { action, PAGE_HOLDER } from "@/core/action";
import { endOtherSessions } from "@/core/auth/accountSessions";

export const signOutOthers = action({
  lane: "person",
  claim: "account",
  name: "signOutOthers",
  // No field but its page's holder: the signed-in session names everything it acts on.
  input: z.object(PAGE_HOLDER),
  run: async (_, { served }) => {
    await endOtherSessions(served.user.id, served.session.id);
    // The sign-in store holds what changed, past every cached read: the device count is read again.
    refresh();
    return { ok: true, value: undefined };
  },
});

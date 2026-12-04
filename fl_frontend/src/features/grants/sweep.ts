import "server-only";

import { grantsPostHandoverPass } from "@/core/generated/client/sdk";

/**
 * Hourly, so a handover whose wait has ended completes late rather than early where a pass is missed, a failure
 * rejecting for the heartbeat to name.
 */
export async function runHandoverPass(): Promise<{ readonly count: { readonly handed_over: number }; readonly open: 0 }> {
  const { handed_over } = await grantsPostHandoverPass();

  return { count: { handed_over }, open: 0 };
}

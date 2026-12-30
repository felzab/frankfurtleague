import "server-only";

import { addressChangeSweepAddressChange } from "@/core/generated/client/sdk";

/** A failure rejects, for the heartbeat to name, and the pass resolves to what it did, `open` the changes it could not end. */
export async function runAddressChangeSweep() {
  const answer = await addressChangeSweepAddressChange();

  return {
    count: {
      address_change_removed: answer.removed,
      address_change_effective: answer.effective,
      address_change_discarded: answer.discarded,
      address_change_failed: answer.failed,
    },
    open: answer.failed,
  };
}

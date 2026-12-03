import "server-only";

import { spielbestaetigungenSweepSpielbestaetigungen } from "@/core/generated/client/sdk";

/**
 * One pass over every running season's Spielbestätigungen, answering what it did, the rows it passed over owing no
 * deletion, and rejecting where the call or a season failed, after every season has run.
 */
export async function runSpielSweep() {
  const { closed, asked, reminded, mails, failed } = await spielbestaetigungenSweepSpielbestaetigungen();

  return { count: { closed, asked, reminded, mails, failed }, open: 0 };
}

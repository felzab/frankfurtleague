import "server-only";

import { spielbestaetigungenSweepSpielbestaetigungen } from "@/core/generated/client/sdk";

/**
 * One pass over every running season's Spielbestätigungen, answering what it did and the rows it passed over owing no
 * deletion.
 */
export async function runSpielbestaetigungSweep() {
  return { count: await spielbestaetigungenSweepSpielbestaetigungen(), open: 0 };
}

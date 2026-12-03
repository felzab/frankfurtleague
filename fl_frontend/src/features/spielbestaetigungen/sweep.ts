import "server-only";

import { spielbestaetigungenSweepSpielbestaetigungen } from "@/core/generated/client/sdk";

/**
 * One pass over every running season, which the backend walks. The scheduler's drain after its jobs sends every mail the
 * pass owed. The fixture pages show what it closed within the `minutes` lifetime their cached read keeps. Answers what it
 * did, the rows it passed over owing no deletion; a call that fails rejects, a season that failed among them, after every
 * season has run.
 */
export async function runSpielSweep() {
  const { closed, asked, reminded, mails, failed } = await spielbestaetigungenSweepSpielbestaetigungen();

  return { count: { closed, asked, reminded, mails, failed }, open: 0 };
}

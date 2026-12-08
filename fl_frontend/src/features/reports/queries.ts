import { cache } from "react";

import { orMissing } from "@/core/errors";
import { photosGetReport, photosGetReports } from "@/core/generated/client/sdk";
import { runAdminRead } from "@/shared/utils/adminRead";

import type { FLReportListResponse, FLReportResponse } from "@/core/generated/client/types";

export async function getReports(): Promise<FLReportListResponse> {
  return runAdminRead(() => photosGetReports());
}

/** `null` once the report is decided, as for a picture never reported. */
export const getReport = cache(async (photoId: string): Promise<FLReportResponse | null> =>
  runAdminRead(() => orMissing(photosGetReport(photoId))),
);

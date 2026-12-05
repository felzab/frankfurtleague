import { redirect } from "next/navigation";

import { withReturnAddress } from "@/core/auth/returnAddress";
import { ROUTES } from "@/core/routes";
import { getSubjectSession } from "@/core/subject";
import { landingTargetOf, owesSignInStep, placesOf } from "@/features/roles/places";

import type { Route } from "next";

async function targetOf(): Promise<Route> {
  // A lookup that failed is the backend's: the chooser reads the person again and fails into the person frame's error card.
  const subject = await getSubjectSession().catch(() => undefined);
  if (subject === undefined) return ROUTES.areaRoles.path();
  if (subject === null) return withReturnAddress(ROUTES.signIn.path(), ROUTES.area.path());
  if (owesSignInStep(subject)) return ROUTES.signInLanding.path();
  return landingTargetOf(placesOf(subject));
}

/** One redirect before anything renders; GET alone, as a link and a document load arrive. */
export async function GET(): Promise<never> {
  // Outside any `try`, as Next documents for a Route Handler: `redirect` throws to lead on.
  redirect(await targetOf());
}

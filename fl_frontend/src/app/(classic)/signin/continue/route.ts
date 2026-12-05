import { redirect } from "next/navigation";

import { getSignInLanding } from "@/core/auth/landing";
import { allowedReturnAddress, RETURN_PARAMETER, withReturnAddress } from "@/core/auth/returnAddress";
import { ROUTES } from "@/core/routes";
import { landingTargetOf, placesOf } from "@/features/roles/places";

import type { NextRequest } from "next/server";

/** Every finished sign-in step lands here for one redirect, an asked return address followed only where the allowlist holds it. */
export async function GET(request: NextRequest): Promise<never> {
  const asked = allowedReturnAddress(request.nextUrl.searchParams.get(RETURN_PARAMETER));
  const { destination, subject, returnsTo } = await getSignInLanding();
  const area = ROUTES.area.path();

  // `/area`'s own landing rule over the person the landing read, so the sign-in lands where `/area` would send it
  // without a second redirect; a backend that did not answer is `/area`'s to say, which asks it again.
  const landing = destination === area ? (asked ?? (subject === null ? area : landingTargetOf(placesOf(subject)))) : null;

  // Outside any `try`, as Next documents for a Route Handler, since `redirect` throws to lead on.
  redirect(landing ?? withReturnAddress(destination, asked ?? returnsTo));
}

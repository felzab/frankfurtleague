import { redirect } from "next/navigation";

import { getPasskeyStep } from "@/core/auth/landing";
import { RETURN_PARAMETER, withReturnAddress } from "@/core/auth/returnAddress";
import { ROUTES } from "@/core/routes";
import { PasskeyStep } from "@/features/auth/PasskeyStep";
import { pageMetadata } from "@/shared/utils/metadata";

type Props = PageProps<"/signin/passkey">;

/** No description: a sign-in page carries none. */
export const metadata = pageMetadata(ROUTES.signInPasskey);

// Never under `/admin`: the session that must reach this page is the one the admin guard is
// refusing, so a page behind that guard is a page nobody can open.

export default async function PasskeyPage({ searchParams }: Props) {
  // The guard judges the requirement per request, so which control stands here is never this page's to decide.
  const step = await getPasskeyStep();
  if (step === null) {
    // A session whose step ended after the proxy let it through, a window closing or a passkey enrolled in another tab,
    // goes on from here, with a mailed link's asked address where the allowlist holds it.
    const asked = (await searchParams)[RETURN_PARAMETER];
    redirect(withReturnAddress(ROUTES.signInLanding.path(), typeof asked === "string" ? asked : null));
  }

  return (
    <PasskeyStep
      step={step.step}
      address={step.email}
      next={ROUTES.signInLanding.path()}
    />
  );
}

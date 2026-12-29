import { boxRulesOf } from "@/core/action";
import { ACCOUNT_COPY } from "@/core/copy/account";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { requireAccountSession } from "@/features/account/account";
import { getAccountAddressChange } from "@/features/account/queries";
import { AccountPage } from "@/kit/AccountPage";
import { pageMetadata } from "@/shared/utils/metadata";

import { startAddressChange } from "./signInActs";
import { SignInBoxes } from "./SignInBoxes";

import type { Copy } from "@/core/copy";
import type { FLAccountAddressChangeOpen } from "@/core/generated/client/types";

export const metadata = pageMetadata(ROUTES.accountSignIn);

/** Worded on the server, where the deadline is written in the league's time zone. */
function pendingOf({ email, valid_until, effective_from }: FLAccountAddressChangeOpen): Copy {
  const { pending } = ACCOUNT_COPY.address;
  return effective_from === null ? pending.new(email, valid_until) : pending.waiting(email, effective_from);
}

async function SignInContent() {
  const { subject, served } = await requireAccountSession(ROUTES.accountSignIn.path());
  const change = await getAccountAddressChange();
  return (
    <SignInBoxes
      email={subject.email}
      pending={change.open === null ? null : pendingOf(change.open)}
      touch={served.isAdmin}
      lastOwner={subject.records.admin_tier === "owner" ? COPY.shared.afterHandover : undefined}
      rules={boxRulesOf(startAddressChange)}
    />
  );
}

export default function AccountSignInPage() {
  return (
    <AccountPage route="accountSignIn">
      <SignInContent />
    </AccountPage>
  );
}

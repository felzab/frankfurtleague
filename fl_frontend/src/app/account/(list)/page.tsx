import { rolesOf } from "@/core/roles";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { requireAccountSession } from "@/features/account/account";
import { getAccountEinwilligungen } from "@/features/account/queries";
import { AccountList, AccountPage } from "@/kit/AccountPage";
import { Callout } from "@/kit/Callout";
import { pageMetadata } from "@/shared/utils/metadata";

import { ACCOUNT_ENTRIES } from "../entries";

import type { Copy } from "@/core/copy";
import type { SubjectSession } from "@/core/subject";

export const metadata = pageMetadata(ROUTES.account);

const { noRole } = SERVER_COPY.area;

/**
 * A confirmation waiting is the person's own to give, so it is said first; a confirmed registration waiting on its team,
 * or a confirmed seat on an application waiting on the league, is no record of the session's, so the entries' own read
 * is asked.
 */
async function noRoleOf(subject: SubjectSession): Promise<Copy | null> {
  const { roles, unconfirmed } = rolesOf(subject);
  if (roles.length > 0) return null;
  if (unconfirmed) return noRole.unconfirmed;
  // Every registration and application it serves is pending and confirmed: a decision moves or deletes the row.
  const { registrierungen, bewerbungen } = await getAccountEinwilligungen();
  if (registrierungen.length > 0) return noRole.notAdmitted;
  return bewerbungen.length > 0 ? noRole.bewerbung : noRole.none;
}

async function AccountListContent() {
  const { subject } = await requireAccountSession(ROUTES.account.path());
  const callout = await noRoleOf(subject);
  return (
    <>
      {callout !== null && (
        <Callout
          tone="info"
          text={callout}
        />
      )}
      <AccountList entries={ACCOUNT_ENTRIES} />
    </>
  );
}

export default function AccountListPage() {
  return (
    <AccountPage route="account">
      <AccountListContent />
    </AccountPage>
  );
}

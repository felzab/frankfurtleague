import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { readAccount, readAreaBack } from "@/features/account/account";
import { GuardedRailFrame } from "@/kit/GuardedRailFrame";

import { ACCOUNT_ENTRIES } from "./entries";

import type { ReactNode } from "react";

const GROUPS = [{ entries: ACCOUNT_ENTRIES }];

export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    // A failed read of the frame's own is answered in the rail frame: Konto's `error.tsx` stands inside this layout.
    <GuardedRailFrame
      groups={GROUPS}
      foot={{ kind: "account", account: readAccount(COPY.template.account) }}
      back={{ read: readAreaBack(), failed: ROUTES.area.path() }}>
      {children}
    </GuardedRailFrame>
  );
}

import { ACCOUNT_COPY } from "@/core/copy/account";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { AccountBox } from "@/kit/AccountBox";

import { AddressBox } from "./AddressBox";
import { requestErasure } from "./signInActs";

import type { Copy } from "@/core/copy";
import type { ComponentProps } from "react";

/** The erasure's box is drawn on the server: its act is a server action's reference, which a Client Component takes as a prop. */
export function SignInBoxes({ lastOwner, ...address }: ComponentProps<typeof AddressBox> & { lastOwner: Copy | undefined }) {
  return (
    <>
      <AddressBox {...address} />
      <AccountBox
        title={COPY.page.accountErasure}
        description={ACCOUNT_COPY.erasure.description({ href: ROUTES.privacyNotice.path(), label: COPY.page.privacyNotice })}
        act={{
          run: requestErasure,
          carry: { holder: address.email },
          button: {
            confirm: { verb: "delete", subject: COPY.template.account, consequence: ACCOUNT_COPY.erasure.consequence, tone: "danger" },
          },
          done: COPY.shared.toast.linkSent,
          locked: lastOwner,
        }}
      />
    </>
  );
}

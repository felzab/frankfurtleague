"use client";

import { useRouter } from "next/navigation";

import { ACCOUNT_COPY } from "@/core/copy/account";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { clientRefusal, describeSetUpRefusal } from "@/features/auth/passkeyAnswers";
import { AccountBox, AccountRows } from "@/kit/AccountBox";
import { ActScope } from "@/kit/DialogOverlay";
import { TextField } from "@/kit/TextField";
import { leaveDocumentFor } from "@/shared/utils/documentNavigation";

import { removePasskey, renamePasskey } from "./passkeyActs";
import { signOutOthers } from "./signOutOthers";

import type { ActionAnswer } from "@/core/action";
import type { BoxRules } from "@/core/boxRules";
import type { Copy } from "@/core/copy";
import type { PasskeyRow } from "@/features/account/security";
import type { AccountRow } from "@/kit/AccountBox";

const PASSKEY = COPY.shared.passkey;

export type Passkeys = {
  readonly rows: readonly PasskeyRow[];
  /** Why the one passkey may not be removed. */
  readonly lastKept: Copy | undefined;
};

export function SecurityBoxes({
  holder,
  passkeys,
  devices,
  renameRules,
}: {
  /** The address the page is drawn for, which every act posts and every touch answers for. */
  holder: string;
  /** `undefined` for a person, who holds no passkey. */
  passkeys: Passkeys | undefined;
  devices: number;
  /** Read on the server, where the rename's lane is. */
  renameRules: BoxRules;
}) {
  const router = useRouter();

  // The library's own registration, a request of the browser's past every server action: the page is read again.
  const runSetUp = async (): Promise<ActionAnswer> => {
    const refusal = await clientRefusal((authClient) => authClient.passkey.addPasskey());
    if (refusal !== null) {
      const reason = describeSetUpRefusal(refusal);
      // A sheet the person closed set nothing up and says nothing.
      return reason === null ? { ok: false, closed: true } : { ok: false, reason };
    }
    router.refresh();
    return { ok: true, value: undefined };
  };

  const rows: AccountRow[] = (passkeys?.rows ?? []).map((passkey) => ({
    id: passkey.id,
    name: { record: passkey.name },
    detail: passkey.dates,
    rename: {
      title: COPY.shared.withObject(PASSKEY, "rename"),
      run: (formData) => {
        formData.set("id", passkey.id);
        formData.set("holder", holder);
        return renamePasskey(formData);
      },
      rules: renameRules,
      field: (
        <TextField
          label={COPY.shared.name}
          name="name"
          kind="text"
          defaultValue={passkey.name}
        />
      ),
    },
    remove: {
      verb: "delete",
      subject: PASSKEY,
      // The removal's touch signs this device in by the passkey that answers it, which the page cannot know among the
      // several a removal is open on, so it words the session it was drawn for.
      consequence: passkey.thisDevice ? ACCOUNT_COPY.passkeys.endsThisDevice : ACCOUNT_COPY.passkeys.endsDevices,
      touch: true,
      locked: passkeys?.lastKept,
      run: async () => {
        const answer = await removePasskey({ id: passkey.id, holder });
        // The removal ended the session this page runs in, so the page renders nothing again: it leaves as a new
        // document, since a soft navigation keeps every hidden route with what it showed that session.
        if (answer.ok && answer.value === "thisDevice") leaveDocumentFor(ROUTES.signIn.path());
        return answer;
      },
    },
  }));

  return (
    // The last other device signed out leaves the focus on the passkeys box's first control, since its own box then
    // holds none, and on the devices box's title for a person, whose page holds no other box.
    <ActScope>
      {passkeys !== undefined && (
        <AccountBox
          title={COPY.shared.passkeys}
          description={ACCOUNT_COPY.passkeys.description}
          act={{
            run: runSetUp,
            button: { label: COPY.shared.withObject(PASSKEY, "setUp") },
            done: COPY.shared.toast.done.setUp,
            touch: { holder },
          }}>
          <AccountRows rows={rows} />
        </AccountBox>
      )}
      <AccountBox
        title={ACCOUNT_COPY.devices.title}
        description={ACCOUNT_COPY.devices.description(devices)}
        // With this device alone there is no other to sign out, so the box holds no act until a second signs in.
        act={
          devices > 1
            ? {
                run: signOutOthers,
                carry: { holder },
                button: {
                  confirm: {
                    verb: "signOut",
                    subject: ACCOUNT_COPY.devices.allOthers,
                    tone: "primary",
                  },
                },
                done: COPY.shared.toast.othersSignedOut,
              }
            : undefined
        }
      />
    </ActScope>
  );
}

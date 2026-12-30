"use client";

import { useState } from "react";

import { ACCOUNT_COPY } from "@/core/copy/account";
import { PUBLIC_COPY } from "@/core/copy/public";
import { COPY } from "@/core/copy/shared";
import { AccountBox, AccountSentence } from "@/kit/AccountBox";
import { Button } from "@/kit/Button";
import { Callout } from "@/kit/Callout";
import { CodeField } from "@/kit/CodeField";
import { Facts } from "@/kit/Facts";
import { FormFooter } from "@/kit/FormFooter";
import { TextField } from "@/kit/TextField";
import { toastAnswer } from "@/kit/Toast";
import { statusOf, useFormAction } from "@/kit/useFormAction";

import { changeAddress, provePrevious, startAddressChange } from "./signInActs";

import type { BoxRules } from "@/core/boxRules";
import type { Copy } from "@/core/copy";

/** The mailbox whose code the box asks for, and the address the change goes to. */
type Step = { readonly mailbox: "previous" | "new"; readonly address: string };

/** The person's address and its change: the new address typed, then a code of the present mailbox, then one of the new. */
export function AddressBox({ email, touch, rules, pending }: { email: string; touch: boolean; rules: BoxRules; pending: Copy | null }) {
  const [step, setStep] = useState<Step | null>(null);

  if (step !== null) {
    return (
      <AccountBox
        title={COPY.shared.emailAddress}
        description={ACCOUNT_COPY.address.description}
        act={undefined}>
        <CodeStep
          // A step of its own for each mailbox, so the second starts with empty boxes and no refusal of the first.
          key={step.mailbox}
          step={step}
          holder={email}
          onPassed={() => setStep(step.mailbox === "previous" ? { ...step, mailbox: "new" } : null)}
          onLeft={() => setStep(null)}
        />
      </AccountBox>
    );
  }

  return (
    <AccountBox
      title={COPY.shared.emailAddress}
      description={ACCOUNT_COPY.address.description}
      act={{
        run: startAddressChange,
        dryRun: true,
        rules,
        // The address the page is drawn for, which every act of the account posts.
        carry: { holder: email },
        button: { label: PUBLIC_COPY.signIn.sendCode },
        done: ACCOUNT_COPY.address.sent,
        after: (posted) => {
          const address = posted.get("email");
          if (typeof address === "string") setStep({ mailbox: "previous", address });
        },
        ...(touch ? { touch: { holder: email } } : {}),
      }}>
      <Facts
        look="free"
        facts={[{ label: COPY.shared.addressChange.current, value: { record: email, address: true } }]}
      />
      {pending !== null && (
        <Callout
          tone="info"
          text={pending}
        />
      )}
      <TextField
        label={COPY.shared.addressChange.new}
        name="email"
        kind="email"
        autofill="email"
      />
    </AccountBox>
  );
}

function CodeStep({ step, holder, onPassed, onLeft }: { step: Step; holder: string; onPassed: () => void; onLeft: () => void }) {
  const { mailbox, address } = step;
  const [attempt, setAttempt] = useState(0);
  const { answer, submit, isPending } = useFormAction(
    async (code: string) => {
      const act = mailbox === "previous" ? provePrevious : changeAddress;
      const answered = await act({ holder, email: address, code });
      if (answered.ok) {
        if (mailbox === "new") toastAnswer(answered, ACCOUNT_COPY.address.changed);
        onPassed();
      } else setAttempt((count) => count + 1);
      return answered;
    },
    { resetOnLeave: true },
  );

  // The typed code's own refusal is a phrase under its boxes; every other answer is a sentence on the status line.
  const wrong = !isPending && answer?.ok === false && answer.reason === PUBLIC_COPY.signIn.refusal.codeWrong;
  return (
    <>
      <AccountSentence sentence={ACCOUNT_COPY.address.codeSent[mailbox]({ record: mailbox === "previous" ? holder : address })} />
      <CodeField
        // Remounted on each refusal, so the boxes empty and the next six digits send by themselves.
        key={attempt}
        label={PUBLIC_COPY.signIn.code}
        name="code"
        align="start"
        error={wrong ? PUBLIC_COPY.signIn.refusal.codeWrong : undefined}
        isBusy={isPending}
        onComplete={submit}
      />
      <FormFooter
        place="section"
        status={wrong ? null : statusOf(answer, false, isPending)}>
        <Button
          variant="secondary"
          label={PUBLIC_COPY.signIn.otherAddress}
          isDisabled={isPending}
          onPress={onLeft}
        />
      </FormFooter>
    </>
  );
}

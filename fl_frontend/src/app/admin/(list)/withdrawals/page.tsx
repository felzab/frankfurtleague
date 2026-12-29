import { boxRulesOf } from "@/core/action";
import { getAdminHolder } from "@/core/auth/guards";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { FLEinwilligungChoice } from "@/core/generated/client/types";
import { ROUTES } from "@/core/routes";
import { Checkbox } from "@/kit/Checkbox";
import { FieldGroup } from "@/kit/FieldGroup";
import { QuestionPage } from "@/kit/QuestionPage";
import { TextField } from "@/kit/TextField";
import { runAdminRead } from "@/shared/utils/adminRead";
import { pageMetadata } from "@/shared/utils/metadata";

import { enterWithdrawal, readWithdrawal } from "./withdrawalActs";

const WORDS = ADMIN_COPY.withdrawal;

export const metadata = pageMetadata(ROUTES.adminWithdrawals);

/**
 * Each choice is a box of its own name rather than one group's, since a posted form keeps one value per name; no league
 * read stands on this page, so the session's own judgement turns a refused reader away.
 */
export default function WithdrawalsPage() {
  return (
    <QuestionPage
      title={{ route: "adminWithdrawals" }}
      verb="enter"
      tone="primary"
      read={readWithdrawal}
      rules={boxRulesOf(readWithdrawal)}
      run={enterWithdrawal}
      holder={runAdminRead(getAdminHolder)}>
      <TextField
        label={COPY.shared.emailAddress}
        name="email"
        kind="email"
      />
      <FieldGroup name={WORDS.object}>
        {Object.values(FLEinwilligungChoice).map((choice) => (
          <Checkbox
            key={choice}
            name={choice}
            label={ADMIN_COPY.einwilligung.choice[choice]}
          />
        ))}
      </FieldGroup>
    </QuestionPage>
  );
}

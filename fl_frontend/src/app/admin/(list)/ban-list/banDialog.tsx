import { boxRulesOf } from "@/core/action";
import { BAN_DURATION_SAISONS } from "@/core/bounds";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { MailRow } from "@/kit/MailRow";

import { enterBan } from "./banActs";
import { BanFields } from "./BanFields";

import type { DialogAct } from "@/kit/dialogAct";

const WORDS = ADMIN_COPY.banList;

export const banDialog = (holder: string, address?: string) =>
  ({
    title: COPY.shared.withObject(COPY.shared.ban, "enter"),
    act: { verb: "enter", object: COPY.shared.ban },
    run: enterBan,
    rules: boxRulesOf(enterBan),
    consequence: WORDS.consequence,
    facts: [{ label: WORDS.duration, value: WORDS.durationSaisons(BAN_DURATION_SAISONS) }],
    touch: { holder },
    mail: (
      <MailRow
        kind="ban"
        case="default"
      />
    ),
    children: <BanFields address={address} />,
  }) satisfies DialogAct;

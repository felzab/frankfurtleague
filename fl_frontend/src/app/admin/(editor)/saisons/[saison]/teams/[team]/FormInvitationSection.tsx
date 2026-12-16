"use client";

import { useState } from "react";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { Callout } from "@/kit/Callout";
import { Facts } from "@/kit/Facts";
import { SectionAct } from "@/kit/SectionAct";
import { appToast } from "@/kit/Toast";
import { copyTextToClipboard } from "@/shared/utils/clipboard";

import { mailInvitation, mintInvitation, revokeInvitation } from "./invitationActs";

import type { ActionAnswer } from "@/core/action";
import type { Copy } from "@/core/copy";
import type { Fact } from "@/kit/Facts";
import type { SectionActItem } from "@/kit/SectionAct";

const WORDS = ADMIN_COPY.team;
const LINK = COPY.shared.link;

export type InvitationView = {
  facts: readonly Fact[];
  /** The live link's id, `null` for a team holding none. */
  live: string | null;
  /** Why the link's mail cannot go: the season stores no registration window, so every link would open closed. */
  sendLocked?: Copy;
};

const TAKEN_BACK = { verb: "withdraw", subject: LINK, consequence: WORDS.linkVoidConsequence, tone: "danger" } as const;
const REPLACED = { verb: "replace", subject: LINK, consequence: WORDS.linkVoidConsequence, tone: "danger" } as const;

/**
 * The minted link is held in the page's state alone, since the store keeps only its hash: it shows once and goes when
 * the page is left.
 */
export function FormInvitationSection({ team, saison, view }: { team: string; saison: string; view: InvitationView }) {
  const [fresh, setFresh] = useState<string | null>(null);
  const key = { team_id: team, saison_id: saison };
  const { facts, live, sendLocked } = view;

  const mint = async (): Promise<ActionAnswer> => {
    const answer = await mintInvitation(key);
    if (!answer.ok) return answer;
    setFresh(answer.value.link);
    return { ok: true, value: undefined };
  };

  const copy = (link: string) => {
    void copyTextToClipboard(link).then((copied) => {
      appToast(copied ? "success" : "danger", copied ? COPY.shared.toast.copied : COPY.shared.failure.unexpected);
    });
  };
  // The minted link's copy, the footer's first act while the link shows: it writes nothing, so it answers in its toast.
  const copying: SectionActItem[] = fresh === null ? [] : [{ label: COPY.shared.copyLink, press: () => copy(fresh) }];

  return (
    <>
      <Facts facts={facts} />
      {fresh !== null && (
        <>
          <Callout
            tone="info"
            text={WORDS.linkOnce}
          />
          <Facts facts={[{ label: LINK, value: { record: fresh } }]} />
        </>
      )}
      {live === null ? (
        <SectionAct acts={[...copying, { act: { verb: "create", object: LINK }, run: mint }]} />
      ) : (
        <SectionAct
          acts={[
            ...copying,
            {
              act: { verb: "send", object: LINK },
              locked: sendLocked,
              done: COPY.shared.toast.linkSent,
              run: () => mailInvitation({ ...key, invitation_id: live }),
            },
            { act: { verb: "replace", object: LINK }, confirm: REPLACED, run: mint },
            {
              act: { verb: "withdraw", object: LINK },
              confirm: TAKEN_BACK,
              run: async () => {
                const answer = await revokeInvitation(key);
                if (answer.ok) setFresh(null);
                return answer;
              },
            },
          ]}
        />
      )}
    </>
  );
}

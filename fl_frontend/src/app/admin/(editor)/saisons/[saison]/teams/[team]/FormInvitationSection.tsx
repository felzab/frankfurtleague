"use client";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { copyWithToast } from "@/kit/CopyButton";
import { Facts } from "@/kit/Facts";
import { SectionAct } from "@/kit/SectionAct";

import { mailInvitation, mintInvitation, revokeInvitation } from "./invitationActs";

import type { Copy } from "@/core/copy";
import type { Fact } from "@/kit/Facts";

const WORDS = ADMIN_COPY.team;
const LINK = COPY.shared.link;

export type InvitationView = {
  facts: readonly Fact[];
  /** `null` for a team holding no live link. */
  live: { id: string; link: string } | null;
  /** Why the link's mail cannot go: the season takes no registration now, so the link would open closed. */
  sendLocked?: Copy;
};

const TAKEN_BACK = { verb: "withdraw", subject: LINK, consequence: WORDS.linkVoidConsequence, tone: "danger" } as const;
const REPLACED = { verb: "replace", subject: LINK, consequence: WORDS.linkVoidConsequence, tone: "danger" } as const;

export function FormInvitationSection({ team, saison, view }: { team: string; saison: string; view: InvitationView }) {
  const key = { team_id: team, saison_id: saison };
  const { facts, live, sendLocked } = view;
  const mint = () => mintInvitation(key);

  return (
    <>
      <Facts facts={live === null ? facts : [...facts, { label: LINK, value: { record: live.link } }]} />
      <SectionAct
        acts={
          live === null
            ? [{ act: { verb: "create", object: LINK }, run: mint }]
            : [
                { label: COPY.shared.copyLink, press: () => copyWithToast(live.link) },
                {
                  act: { verb: "send", object: LINK },
                  locked: sendLocked,
                  done: COPY.shared.toast.linkSent,
                  run: () => mailInvitation({ ...key, invitation_id: live.id }),
                },
                { act: { verb: "replace", object: LINK }, confirm: REPLACED, run: mint },
                { act: { verb: "withdraw", object: LINK }, confirm: TAKEN_BACK, run: () => revokeInvitation(key) },
              ]
        }
      />
    </>
  );
}

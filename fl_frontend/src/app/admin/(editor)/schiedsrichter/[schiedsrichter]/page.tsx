import { notFound } from "next/navigation";

import { boxRulesOf } from "@/core/action";
import { getAdminHolder } from "@/core/auth/guards";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { SCHIEDSRICHTER_WORDINGS } from "@/core/einwilligungWordings";
import { dayOf, formatDate } from "@/core/format";
import { mailToFacts } from "@/core/mailToFacts";
import { ROUTES } from "@/core/routes";
import { deliveryChip } from "@/features/outbox/deliveryChip";
import { getSchiedsrichterById } from "@/features/schiedsrichter/queries";
import { schiedsrichterChip } from "@/features/schiedsrichter/schiedsrichterChip";
import { adminIdParamOf } from "@/shared/utils/adminRead";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import { saveSchiedsrichter } from "./saveSchiedsrichter";
import { SchiedsrichterEditor } from "./SchiedsrichterEditor";
import { valuesOf } from "./schiedsrichterValues";

import type { Copy } from "@/core/copy";
import type { FLSchiedsrichterSingleResponse } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";
import type { Fact } from "@/kit/Facts";
import type { Metadata } from "next";

type Props = PageProps<"/admin/schiedsrichter/[schiedsrichter]">;

const WORDS = ADMIN_COPY.schiedsrichter;
const EINWILLIGUNG = ADMIN_COPY.einwilligung;

/** The referee the address names, retired or not: `null` for a malformed id and for one no referee holds. */
async function findSchiedsrichter(params: Props["params"]) {
  const id = await adminIdParamOf(params, "schiedsrichter");
  return id === null ? null : getSchiedsrichterById(id);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(findSchiedsrichter(params), ({ schiedsrichter }) =>
    pageMetadata(ROUTES.adminSchiedsrichterRecord, ROUTES.adminSchiedsrichterRecord.path(schiedsrichter.id), {
      title: { record: schiedsrichter.name },
    }),
  );
}

/**
 * The state's chip, then what the last confirmation mail met where it met trouble, such as a complaint after a confirmed
 * entry's delivery.
 */
function chipsOf({ schiedsrichter, delivery }: FLSchiedsrichterSingleResponse): { chip: ChipProps; flag?: ChipProps } {
  const mail = deliveryChip(delivery);
  return { chip: schiedsrichterChip(schiedsrichter), ...(mail === null ? {} : { flag: mail }) };
}

/**
 * Where the confirmation stands, by the day that says it: confirmed on, or the link's deadline, ahead or passed, the
 * backend judging which by the rule its press refuses on.
 */
function standingOf({ schiedsrichter: { state, einwilligung, confirmation } }: FLSchiedsrichterSingleResponse): Copy | null {
  switch (state) {
    case "confirmed":
      return einwilligung === null ? null : WORDS.confirmedOn(dayOf(einwilligung.confirmed_at));
    case "valid":
      return COPY.shared.answerBy(dayOf(confirmation.deadline));
    case "expired":
      return COPY.shared.expiredOn(dayOf(confirmation.deadline));
  }
}

/** The name's answer stands in the words of the option chosen. */
function answerFacts({ schiedsrichter: { einwilligung } }: FLSchiedsrichterSingleResponse): Fact[] {
  if (einwilligung === null) return [];
  return [
    { label: EINWILLIGUNG.nameOnSite, value: { record: SCHIEDSRICHTER_WORDINGS.scope.options[einwilligung.scope] } },
    { label: EINWILLIGUNG.media, value: einwilligung.media ? EINWILLIGUNG.yes : EINWILLIGUNG.no },
  ];
}

function confirmationFacts(read: FLSchiedsrichterSingleResponse): Fact[] {
  return [
    { label: COPY.shared.facts.state, value: standingOf(read) ?? COPY.shared.noValue },
    {
      label: ADMIN_COPY.sentOn,
      value: { record: formatDate(dayOf(read.schiedsrichter.confirmation.sent_at)) },
      figures: true,
    },
    ...answerFacts(read),
  ];
}

export default async function SchiedsrichterEditorPage({ params }: Props) {
  const [found, holder] = await Promise.all([findSchiedsrichter(params), getAdminHolder()]);
  if (found === null) notFound();
  const schiedsrichter = found.schiedsrichter;
  const { state } = schiedsrichter;
  const retired = schiedsrichter.inactive_since !== null;
  // A link goes only to a live entry waiting on its answer, its link standing or lapsed, as the invite's own refusals say.
  const asking = (state === "valid" || state === "expired") && !retired;

  return (
    <SchiedsrichterEditor
      title={{ record: schiedsrichter.name }}
      {...chipsOf(found)}
      record={{ id: schiedsrichter.id, version: schiedsrichter.version, values: valuesOf(schiedsrichter) }}
      holder={holder}
      rules={boxRulesOf(saveSchiedsrichter)}
      address={state === "confirmed" ? "fixed" : "asks"}
      confirmation={confirmationFacts(found)}
      asking={asking}
      // The return mails a fresh link where it owes one, which the read says (`reactivation_mails_link`), so the question
      // names that mail and no other.
      danger={
        retired
          ? { kind: "reactivate", facts: schiedsrichter.reactivation_mails_link ? mailToFacts([schiedsrichter.name]) : [] }
          : { kind: "retire" }
      }
    />
  );
}

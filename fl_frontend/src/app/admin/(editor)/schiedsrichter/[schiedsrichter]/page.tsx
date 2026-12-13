import { notFound } from "next/navigation";

import { boxRulesOf } from "@/core/action";
import { getAdminHolder } from "@/core/auth/guards";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { SCHIEDSRICHTER_WORDINGS } from "@/core/einwilligungWordings";
import { dayOf, formatDate } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { deliveryChip } from "@/features/outbox/deliveryChip";
import { getSchiedsrichterById } from "@/features/schiedsrichter/queries";
import { schiedsrichterChip } from "@/features/schiedsrichter/schiedsrichterChip";
import { schiedsrichterName } from "@/features/schiedsrichter/schiedsrichterName";
import { adminSpielName, whenOf } from "@/features/spiele/blocks";
import { schiedsrichterTeamOptions } from "@/features/teams/options";
import { adminIdParamOf } from "@/shared/utils/adminRead";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import { saveSchiedsrichter } from "./saveSchiedsrichter";
import { SchiedsrichterEditor } from "./SchiedsrichterEditor";
import { valuesOf } from "./schiedsrichterValues";

import type { Copy } from "@/core/copy";
import type { FLSchiedsrichterSingleResponse, FLSpielJoinedAdmin } from "@/core/generated/client/types";
import type { CardActRowProps } from "@/kit/Card";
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
    { label: EINWILLIGUNG.naming, value: { record: SCHIEDSRICHTER_WORDINGS.scope.options[einwilligung.scope] } },
    { label: EINWILLIGUNG.media, value: einwilligung.media ? EINWILLIGUNG.yes : EINWILLIGUNG.no },
  ];
}

/** The last look at the licence: its day, and who looked until the hourly pass clears the address once the licence ends. */
function seenFacts({ schiedsrichter: { schein_seen_at: seenAt, schein_seen_by: seenBy } }: FLSchiedsrichterSingleResponse): Fact[] {
  if (seenAt === null) return [];
  const day = { record: formatDate(new Date(seenAt)) };
  return [{ label: WORDS.scheinSeen, value: COPY.shared.line([day, seenBy === null ? null : { record: seenBy }]) }];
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
      title={schiedsrichterName(schiedsrichter)}
      {...chipsOf(found)}
      record={{ id: schiedsrichter.id, version: schiedsrichter.version, values: valuesOf(schiedsrichter) }}
      teams={schiedsrichterTeamOptions(found.teams)}
      holder={holder}
      rules={boxRulesOf(saveSchiedsrichter)}
      address={state === "confirmed" ? "fixed" : "asks"}
      seen={seenFacts(found)}
      confirmation={confirmationFacts(found)}
      asking={asking}
      bookings={found.bookings.map(bookingRow)}
      // The retirement's own refusal, its matches listed above it.
      danger={
        retired ? { kind: "reactivate" } : { kind: "retire", ...(found.bookings.length === 0 ? {} : { locked: ADMIN_COPY.spieleToComeLocked }) }
      }
    />
  );
}

/** A match still to come that books the referee, leading to its editor. */
function bookingRow(spiel: FLSpielJoinedAdmin): CardActRowProps & { id: string } {
  return {
    id: spiel.id,
    href: ROUTES.adminSpiel.path(spiel.saison_id, spiel.id),
    name: adminSpielName(spiel),
    line: whenOf(spiel),
  };
}

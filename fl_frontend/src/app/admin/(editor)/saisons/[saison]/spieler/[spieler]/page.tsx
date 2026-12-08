import { notFound } from "next/navigation";

import { boxRulesOf } from "@/core/action";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { SPIELER_WORDINGS } from "@/core/einwilligungWordings";
import { dayOf, formatDate } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { removePicture } from "@/features/reports/removalActs";
import { RemovalDialog } from "@/features/reports/RemovalDialog";
import { positionOptions, stufeOptions } from "@/features/spieler/options";
import { getSpielerSaison } from "@/features/spieler/queries";
import { rowState } from "@/features/spieler/rowChip";
import { personName } from "@/features/spieler/spielerName";
import { adminIdParamOf } from "@/shared/utils/adminRead";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import { saveSpieler } from "./saveSpieler";
import { SpielerEditor } from "./SpielerEditor";
import { valuesOf } from "./spielerValues";

import type { FLSpielerSaisonAdminResponse } from "@/core/generated/client/types";
import type { Fact } from "@/kit/Facts";
import type { Metadata } from "next";

type Props = PageProps<"/admin/saisons/[saison]/spieler/[spieler]">;

const WORDS = ADMIN_COPY.spieler;
const EINWILLIGUNG = ADMIN_COPY.einwilligung;

/** `null` too for a person out of that season's squad. */
async function findSpieler(params: Props["params"]) {
  const id = await adminIdParamOf(params, "spieler");
  if (id === null) return null;
  const { saison } = await params;
  const found = await getSpielerSaison(id, saison);
  return found === null ? null : { id, saison, found };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(findSpieler(params), ({ id, saison, found }) =>
    pageMetadata(ROUTES.adminSpielerRecord, ROUTES.adminSpielerRecord.path(saison, id), { title: { record: personName(found.person) } }),
  );
}

function personFacts({ person }: FLSpielerSaisonAdminResponse): Fact[] {
  return [{ label: COPY.shared.emailAddress, link: { href: `mailto:${person.email}`, label: { record: person.email } } }];
}

function kaderFacts({ kader }: FLSpielerSaisonAdminResponse): Fact[] {
  return [
    { label: COPY.shared.facts.team, value: kader.team_name === null ? COPY.shared.noValue : { record: kader.team_name } },
    ...(kader.inactive_since === null
      ? []
      : [{ label: WORDS.deregisteredOn, value: { record: formatDate(dayOf(kader.inactive_since)) }, figures: true }]),
  ];
}

/** In the words the person chose it in. */
function einwilligungFacts({ person: { einwilligung } }: FLSpielerSaisonAdminResponse): Fact[] {
  return [
    { label: EINWILLIGUNG.naming, value: { record: SPIELER_WORDINGS.scope.options[einwilligung.scope] } },
    { label: EINWILLIGUNG.media, value: einwilligung.media ? EINWILLIGUNG.yes : EINWILLIGUNG.no },
    { label: WORDS.confirmedOn, value: { record: formatDate(dayOf(einwilligung.confirmed_at)) }, figures: true },
  ];
}

export default async function SpielerEditorPage({ params }: Props) {
  const located = await findSpieler(params);
  if (located === null) notFound();
  const { id, saison, found } = located;
  const { kader } = found;
  const chip = rowState(kader);
  // The return refuses a row whose club a replacement took out of the season, which the read serves as no club's name,
  // and `kader_rolle_taken` a role another live row holds.
  const reactivationLock =
    kader.team_name === null
      ? ADMIN_COPY.teamNotInSaison
      : kader.rolle !== null && found.taken_rollen.includes(kader.rolle)
        ? COPY.shared.field.taken
        : undefined;

  return (
    <SpielerEditor
      title={{ record: personName(found.person) }}
      chip={chip}
      record={{ id, version: found.version, values: valuesOf(found) }}
      saison={saison}
      ended={found.saison_status === "past"}
      person={personFacts(found)}
      photo={
        found.photo_id === null ? undefined : (
          <RemovalDialog
            kind="spieler"
            id={found.photo_id}
            rules={boxRulesOf(removePicture)}
          />
        )
      }
      kader={kaderFacts(found)}
      einwilligung={einwilligungFacts(found)}
      rules={boxRulesOf(saveSpieler)}
      positions={positionOptions()}
      stufen={stufeOptions(found.allowed_stufen, kader.stufe)}
      takenRollen={found.taken_rollen}
      danger={
        kader.inactive_since === null
          ? { kind: "deregister" }
          : { kind: "reactivate", ...(reactivationLock === undefined ? {} : { locked: reactivationLock }) }
      }
    />
  );
}

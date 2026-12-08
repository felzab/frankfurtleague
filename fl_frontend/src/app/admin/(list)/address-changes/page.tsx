import { boxRulesOf } from "@/core/action";
import { ADDRESS_CHANGE_WAITING_PERIOD } from "@/core/addressChange";
import { getAdminHolder } from "@/core/auth/guards";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { formatInstantShort } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getAddressChanges } from "@/features/address-change/queries";
import { deliveryChip } from "@/features/outbox/deliveryChip";
import { ListPage } from "@/kit/ListPage";
import { MailRow } from "@/kit/MailRow";
import { EXPIRED_CHIP } from "@/kit/stateChips";
import { pageMetadata } from "@/shared/utils/metadata";

import { startLostMailboxChange } from "./addressChangeActs";
import { ChangeActs } from "./ChangeActs";
import { StartFields } from "./StartFields";

import type { FLAddressChangeAdminOpen, FLAddressChangeWaitsOn } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";
import type { Fact } from "@/kit/Facts";
import type { ListCreate } from "@/kit/ListPage";
import type { TableHead, TableRow } from "@/kit/Table";

const WORDS = ADMIN_COPY.addressChange;

const START = COPY.shared.withObject(COPY.shared.addressChange.change, "enter");

export const metadata = pageMetadata(ROUTES.adminAddressChanges);

async function readChanges() {
  const [{ changes }, holder] = await Promise.all([getAddressChanges(), getAdminHolder()]);
  return { changes, holder };
}

const WAITS_ON_TONE: Readonly<Record<FLAddressChangeWaitsOn, ChipProps["tone"]>> = {
  previous_address: "warn",
  new_address: "warn",
  waiting_period: "info",
};

const chipOf = ({ expired, waits_on }: FLAddressChangeAdminOpen): ChipProps =>
  expired ? EXPIRED_CHIP : { tone: WAITS_ON_TONE[waits_on], label: WORDS.waitsOn[waits_on] };

function untilOf({ effective_from, valid_until, waits_on }: FLAddressChangeAdminOpen) {
  if (waits_on === "waiting_period" && effective_from !== null) return WORDS.from(effective_from);
  return valid_until === null ? undefined : WORDS.until(valid_until);
}

function endFactsOf({ address, email, effective_from }: FLAddressChangeAdminOpen): ReadonlyArray<Fact> {
  return [
    { label: COPY.shared.facts.before, value: { record: address, address: true } },
    { label: COPY.shared.facts.after, value: { record: email, address: true } },
    ...(effective_from === null ? [] : [{ label: COPY.shared.facts.effectiveFrom, value: { record: formatInstantShort(effective_from) } }]),
  ];
}

/**
 * The moment a step ends stands on the row's muted line, since a column for it would leave the two addresses too little
 * of the table beside the two chips.
 */
function rowOf(change: FLAddressChangeAdminOpen, holder: string): TableRow {
  const delivery = deliveryChip(change.delivery);
  const until = untilOf(change);
  // A fresh link serves only the step that waits on the new mailbox.
  const resends = change.waits_on === "new_address";
  return {
    id: change.id,
    name: { record: change.address, address: true },
    chip: chipOf(change),
    ...(delivery === null ? {} : { delivery }),
    ...(until === undefined ? {} : { line: until }),
    cells: { after: { record: change.email, address: true } },
    acts: (
      <ChangeActs
        id={change.id}
        resends={resends}
        verb={change.waits_on === "waiting_period" ? "withdraw" : "discard"}
        facts={endFactsOf(change)}
        // Only the end of a holder's change in its wait is mailed.
        mail={
          change.holder !== null && change.waits_on === "waiting_period" ? (
            <MailRow
              kind="grant"
              case="address_withdrawn"
            />
          ) : undefined
        }
        holder={holder}
      />
    ),
  };
}

/**
 * The rows stack below 62 rem (`wide`), where a row cannot hold both addresses whole, the widest chip and the two buttons
 * on one line.
 */
const HEAD: TableHead = {
  nameLabel: COPY.shared.facts.before,
  wide: true,
  state: { label: COPY.shared.facts.state, delivery: true },
  columns: [{ key: "after", label: COPY.shared.facts.after, hideOnPhone: true, onLine: "labelled", width: "line", cut: true }],
};

/** The server answers a holder's change for the owner alone, and an administrator's own change never. */
export default function AddressChangesPage() {
  const read = readChanges();
  return (
    <ListPage
      head={{ scope: "area", title: { route: "adminAddressChanges" } }}
      create={read.then(({ changes, holder }): ListCreate => ({
        title: START,
        act: { verb: "enter", object: COPY.shared.addressChange.change },
        run: startLostMailboxChange,
        rules: boxRulesOf(startLostMailboxChange),
        consequence: SERVER_COPY.mail.addressChange.administrator.waits(ADDRESS_CHANGE_WAITING_PERIOD),
        touch: { holder },
        children: (
          <>
            <StartFields running={changes.map(({ address }) => address)} />
            <MailRow
              kind="address_change_notice"
              case="waiting_period"
            />
          </>
        ),
      }))}
      list={{
        kind: "table",
        head: HEAD,
        content: read.then(({ changes, holder }) => ({
          table: {
            label: ROUTES.adminAddressChanges.title,
            rows: changes.map((change) => rowOf(change, holder)),
            empty: { kind: "none", plural: ROUTES.adminAddressChanges.title, glyph: "email" } as const,
          },
        })),
      }}
    />
  );
}

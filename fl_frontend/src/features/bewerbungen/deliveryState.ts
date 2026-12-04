import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";

import type { FLOutboxDeliveryState, FLOutboxRowState, FLOutboxStatus } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";

const DELIVERY = ADMIN_COPY.delivery;

/** What the provider reported, as a seat's row says it; the ordinary course says nothing. */
const REPORTED: Readonly<Record<FLOutboxDeliveryState, ChipProps | null>> = {
  delivered: null,
  delayed: { tone: "warn", label: DELIVERY.delayed },
  undeliverable: { tone: "danger", label: DELIVERY.undeliverable },
  suppressed: { tone: "danger", label: DELIVERY.suppressed },
  complaint: { tone: "danger", label: DELIVERY.complaint },
};

/** What the outbox did with the mail where the provider said nothing. */
const OWED: Readonly<Record<FLOutboxRowState, ChipProps | null>> = {
  open: null,
  sent: null,
  dropped: null,
  // Red as the provider's suppression is: in both the mail does not arrive.
  barred: { tone: "danger", label: COPY.shared.field.barred },
  // A stack that mails nothing filed it: no address is at fault, and nothing failed.
  held: { tone: "neutral", label: DELIVERY.held },
  abandoned: { tone: "danger", label: DELIVERY.abandoned },
};

export function deliveryChip(status: FLOutboxStatus | null): ChipProps | null {
  if (status === null) return null;
  return status.delivery === null ? OWED[status.state] : REPORTED[status.delivery.state];
}

"use client";

import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";
import { copyWithToast } from "./CopyButton";
import { Menu } from "./Menu";

const WORDS = COPY.shared.calendar;

export function CalendarMenu({ address }: { address: string }) {
  return (
    <Menu
      label={WORDS.trigger}
      placement="below"
      align="end"
      trigger={
        <Button
          variant="quiet"
          leadingIcon="calendar"
          label={WORDS.trigger}
        />
      }
      head={{ detail: WORDS.notice }}
      groups={[
        [
          // The scheme a calendar app subscribes by, where `https:` would hand the browser the file once.
          { kind: "link", href: `webcal:${address.slice(address.indexOf("//"))}`, label: WORDS.subscribe },
          { kind: "action", label: COPY.shared.copyLink, onAction: () => copyWithToast(address) },
        ],
      ]}
    />
  );
}

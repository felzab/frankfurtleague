"use client";

import { COPY } from "@/core/copy/shared";
import { copyTextToClipboard } from "@/shared/utils/clipboard";

import { Button } from "./Button";
import { Menu } from "./Menu";
import { appToast } from "./Toast";

const WORDS = COPY.shared.calendar;

/** A club's matches of one season as a calendar subscription, its notice over the two ways to take its `address`. */
export function CalendarMenu({ saison, address }: { saison: string; address: string }) {
  const copy = () => {
    void copyTextToClipboard(address).then((copied) => {
      appToast(copied ? "success" : "danger", copied ? COPY.shared.toast.copied : COPY.shared.failure.unexpected);
    });
  };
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
      head={{ detail: WORDS.notice(saison) }}
      groups={[
        [
          // The scheme a calendar app subscribes by, where `https:` would hand the browser the file once.
          { kind: "link", href: `webcal:${address.slice(address.indexOf("//"))}`, label: WORDS.subscribe },
          { kind: "action", label: COPY.shared.copyLink, onAction: copy },
        ],
      ]}
    />
  );
}

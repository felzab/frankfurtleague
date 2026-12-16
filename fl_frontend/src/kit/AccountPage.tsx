import { COPY } from "@/core/copy/shared";

import { cardHover, cardSurface, rowHeight, stacked } from "./cardStyles";
import { SignOutRow } from "./FrameNav";
import { hoverLook } from "./hoverStyles";
import { Icon } from "./Icon";
import { formColumn, RailPage } from "./RailFrame";
import { RowEnd } from "./RowEnd";
import { tv } from "./tv";
import { NavigationLink } from "./WholePage";

import type { Copy } from "@/core/copy";
import type { Route } from "next";
import type { ReactNode } from "react";
import type { IconName } from "./Icon";

type AccountRoute = "account" | "accountSignIn" | "accountSecurity" | "accountEntries";

export function AccountPage({ route, children }: { route: AccountRoute; children: ReactNode }) {
  return (
    <RailPage
      scope="area"
      title={{ route }}>
      <div className={formColumn()}>{children}</div>
    </RailPage>
  );
}

export type AccountEntry = { id: string; label: Copy; icon: IconName; href: Route };

const list = tv({
  slots: {
    root: cardSurface({ class: "overflow-hidden" }),
    // One line, cut where it is long, so the row stands at the fixed height of a one-line row.
    row: `flex ${rowHeight({ form: "fixed" })} items-center gap-3 ${stacked()} px-4 text-base font-medium text-fg lg:text-sm`,
    // As wide as the glyph it holds, so a row without one keeps its words in line with the others'.
    glyph: "w-4.5 shrink-0 text-fg-muted",
    words: "min-w-0 flex-1 truncate",
  },
  variants: {
    host: {
      link: { row: cardHover() },
      // A button is as wide as its words and centres them, where a link fills the card from its start.
      button: { row: `w-full text-start ${hoverLook({ host: "aria" })}` },
    },
  },
});

/** Konto's pages as the phone opens on them, each row the link to its page, and the sign-out as the last row. */
export function AccountList({ entries }: { entries: ReadonlyArray<AccountEntry> }) {
  const slots = list();
  return (
    <nav
      aria-label={COPY.template.account}
      className={slots.root()}>
      {entries.map((entry) => (
        <NavigationLink
          key={entry.id}
          href={entry.href}
          data-kit-focus="inset"
          className={slots.row({ host: "link" })}>
          <span className={slots.glyph()}>
            <Icon
              glyph={entry.icon}
              size={18}
            />
          </span>
          <span className={slots.words()}>{entry.label}</span>
          <RowEnd />
        </NavigationLink>
      ))}
      <SignOutRow className={slots.row({ host: "button" })}>
        <span className={slots.glyph()} />
        <span className={slots.words()}>{COPY.shared.verb.signOut}</span>
      </SignOutRow>
    </nav>
  );
}

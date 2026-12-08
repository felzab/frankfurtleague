"use client";

import { Button, Disclosure, DisclosurePanel } from "react-aria-components/Disclosure";

import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";

import { buttonLook } from "./buttonStyles";
import { card } from "./cardStyles";
import { FieldGroup } from "./FieldGroup";
import { Icon } from "./Icon";
import { Link } from "./Link";
import { tv } from "./tv";

import type { DataPerKind } from "@/core/mail/mailKinds";
import type { ReactElement } from "react";

// Out by the quiet buttons' own padding, so the first glyph stands on the fields' edge.
const mailActs = tv({ base: "-ms-3.5 flex flex-wrap" });

/** The last group of a dialog whose act mails: the way to a sample of the first mail it sends, naming no recipient. */
export function MailRow({
  kind,
  case: sample,
  note,
}: {
  kind: keyof DataPerKind;
  /** The sample's key among its kind's cases, a plain string, since the samples are the server's alone. */
  case: string;
  /** The box for a note the mail carries, behind „Notiz“, which names it; folded, it stays mounted and posts its text. */
  note?: ReactElement;
}) {
  const show = (
    <Link
      href={`${ROUTES.adminMail.path(kind)}?case=${sample}`}
      placement="button"
      look="quiet"
      newTab
      leadingIcon="email"
      label={COPY.shared.mail.show}
    />
  );
  return (
    <FieldGroup name={COPY.shared.email}>
      {note === undefined ? (
        <div className={mailActs()}>{show}</div>
      ) : (
        <Disclosure className="group/fold w-full">
          <div className={mailActs()}>
            {show}
            <Button
              slot="trigger"
              data-kit-focus="ring"
              className={buttonLook({ look: "quiet", host: "aria" })}>
              <span className={card({ fold: true }).chevron()}>
                <Icon
                  glyph="forward"
                  size={16}
                />
              </span>
              {COPY.shared.note}
            </Button>
          </div>
          <DisclosurePanel>
            {/* The padding is the box's, since a folded panel still draws its own. */}
            <div className="pt-2">{note}</div>
          </DisclosurePanel>
        </Disclosure>
      )}
    </FieldGroup>
  );
}

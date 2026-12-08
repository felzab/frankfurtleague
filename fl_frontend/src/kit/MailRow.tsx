import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";

import { FieldGroup } from "./FieldGroup";
import { Link } from "./Link";

import type { DataPerKind } from "@/core/mail/mailKinds";

/** The last group of a dialog whose act mails: the way to a sample of the first mail it sends, naming no recipient. */
export function MailRow({
  kind,
  case: sample,
}: {
  kind: keyof DataPerKind;
  /** The sample's key among its kind's cases, a plain string, since the samples are the server's alone. */
  case: string;
}) {
  return (
    <FieldGroup name={COPY.shared.email}>
      {/* Out by the quiet button's own padding, so its glyph stands on the fields' edge. */}
      <div className="-ms-3.5">
        <Link
          href={`${ROUTES.adminMail.path(kind)}?case=${sample}`}
          placement="button"
          look="quiet"
          newTab
          leadingIcon="email"
          label={COPY.shared.mail.show}
        />
      </div>
    </FieldGroup>
  );
}

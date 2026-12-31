import { SERVER_COPY } from "@/core/serverCopy";
import { Link } from "@/kit/Link";

import type { Route } from "next";

/** The way to a match's ticket page, which opens in a new tab as every other site's address does. */
export function TicketLink({ href }: { href: Route }) {
  return (
    <Link
      href={href}
      placement="button"
      look="primary"
      label={SERVER_COPY.tickets.buy}
    />
  );
}

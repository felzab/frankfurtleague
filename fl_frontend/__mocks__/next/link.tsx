import { format } from "node:url";

import type NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * Next's link as a bare `vi.mock("next/link")` loads it: an anchor saying it navigates on the client and what it was
 * asked to prefetch, whose press calls `onNavigate`, as Next's does for a same-site address, and goes nowhere.
 */
export default function Link({ href, prefetch, onNavigate, replace: _replace, scroll: _scroll, ...props }: ComponentProps<typeof NextLink>) {
  return (
    <a
      {...props}
      href={typeof href === "string" ? href : format(href)}
      data-client-navigation
      data-prefetch={String(prefetch)}
      onClick={(event) => {
        event.preventDefault();
        onNavigate?.({ preventDefault: () => undefined });
      }}
    />
  );
}

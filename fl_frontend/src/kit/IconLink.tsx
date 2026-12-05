"use client";

import { Focusable } from "react-aria-components/Focusable";

import { Icon } from "./Icon";
import { Tooltip } from "./Tooltip";
import { NavigationLink } from "./WholePage";

import type { Copy } from "@/core/copy";
import type { Route } from "next";
import type { IconName } from "./Icon";

/**
 * A glyph alone named by its tooltip, a client module of its own since the tooltip holds state, so a page of other
 * links stays server-rendered with no React Aria.
 */
export function IconLink({
  href,
  icon,
  label,
  className,
  target,
  rel,
}: {
  href: Route;
  icon: IconName;
  label: Copy;
  className: string;
  target: string | undefined;
  rel: string | undefined;
}) {
  return (
    <Tooltip label={label}>
      <Focusable>
        <NavigationLink
          href={href}
          target={target}
          rel={rel}
          aria-label={label}
          data-kit-focus="ring"
          className={className}>
          <Icon
            glyph={icon}
            size={16}
          />
        </NavigationLink>
      </Focusable>
    </Tooltip>
  );
}

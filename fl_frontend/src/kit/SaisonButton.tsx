"use client";

import { useParams, usePathname } from "next/navigation";

import { Button as AriaButton } from "react-aria-components/Button";

import { COPY } from "@/core/copy/shared";

import { counterpart, useFrameSaison } from "./FrameNav";
import { hoverLook } from "./hoverStyles";
import { Icon } from "./Icon";
import { Menu } from "./Menu";
import { useRailCollapsed } from "./railContext";
import { railFade } from "./railStyles";
import { tv } from "./tv";
import { usePressed } from "./WholePage";

const trigger = tv({
  slots: {
    place: "",
    // Under the pointer and pressed, the one hover layer, on the rail and on the band alike.
    root: `inline-flex items-center justify-between gap-2 rounded-lg border text-sm whitespace-nowrap ${hoverLook({ host: "aria" })}`,
    lines: "grid min-w-0 gap-1 text-start",
    name: "truncate",
    span: "font-numeric text-xs font-normal text-fg-muted",
    arrow: "flex",
    glyph: "",
  },
  variants: {
    // Collapsed, the rail's glyph fades in over the box's 16-px inset, centred in the 72-px rail, the season's year under
    // it and past both its edges; the band holds one line, since the season's span does not fit beside the wordmark.
    placement: {
      rail: {
        place: "px-3 pt-3 pb-1",
        root: "relative min-h-14 w-full overflow-hidden border-border bg-transparent px-4 py-2 font-semibold text-fg",
        lines: railFade(),
        arrow: railFade({ class: "text-fg-muted" }),
        glyph:
          "absolute inset-y-0 left-4 grid w-4 place-content-center justify-items-center gap-0.5 text-fg-muted opacity-0 transition-opacity duration-(--motion-in) group-data-collapsed:opacity-100",
      },
      band: {
        place: "ms-auto shrink-0",
        // Narrower padding where only enlarged text makes the band this narrow, so the button fits beside the mark.
        root: "h-8 border-on-brand/45 bg-transparent px-3 font-medium text-on-brand @max-[10rem]:px-1.5 pointer-coarse:h-10",
        arrow: "text-on-brand/80",
      },
    },
    // With one season there is nowhere to switch to, yet it stays a menu: its arrow is dimmed.
    single: {
      true: { arrow: "opacity-45" },
    },
  },
});

/**
 * Switching season, each entry the page shown in that season, read from the address on the client so the layout
 * placing the frame need not know the page beneath it.
 */
export function SaisonButton({ placement }: { placement: "rail" | "band" }) {
  const saison = useFrameSaison();
  const collapsed = useRailCollapsed();
  const path = usePathname();
  const params = useParams();
  const links =
    saison === null
      ? []
      : saison.entries.map(({ id }) => ({ id, href: counterpart({ path, params, to: id, home: saison.home, pages: saison.pages }) }));
  // From the press of another season, the button names the one the navigation goes to.
  const pressed = usePressed(links.map((link) => link.href));
  if (saison === null) return null;

  const { place, root, lines, name, span, arrow, glyph } = trigger({ placement, single: saison.entries.length < 2 });
  const shown = links.find((link) => link.href === pressed)?.id ?? saison.active;
  const active = saison.entries.find((entry) => entry.id === shown);
  return (
    <div className={place()}>
      <Menu
        label={COPY.shared.saison}
        placement="below"
        // In the collapsed rail the list opens beside the button, at the rail's edge.
        beside={placement === "rail" && collapsed}
        // In the rail the list is as wide as the button it opens from; on the band, as wide as its entries.
        width={placement === "rail" ? "trigger" : "content"}
        groups={[
          links.map(({ id, href }) => ({
            kind: "link" as const,
            label: COPY.shared.saisonName(id),
            href,
            isCurrent: id === saison.active,
            // Back skips a switch between a page's seasons, yet returns to a page naming no season, which the switch leaves.
            replace: typeof params.saison === "string",
          })),
        ]}
        trigger={
          <AriaButton
            data-kit-focus="ring"
            className={root()}>
            {placement === "rail" ? (
              <>
                <span className={glyph()}>
                  <Icon
                    glyph="saison"
                    size={16}
                  />
                  <span
                    aria-hidden
                    className="font-numeric text-xs text-fg">
                    {shown}
                  </span>
                </span>
                <span className={lines()}>
                  <span className={name()}>{COPY.shared.saisonName(shown)}</span>
                  <span className={span()}>{active?.span}</span>
                </span>
              </>
            ) : (
              COPY.shared.saisonName(shown)
            )}
            <span className={arrow()}>
              <Icon
                glyph="expand"
                size={16}
              />
            </span>
          </AriaButton>
        }
      />
    </div>
  );
}

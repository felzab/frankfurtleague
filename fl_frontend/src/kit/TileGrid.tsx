import Image from "next/image";

import { BlockBox } from "./BlockBox";
import { cardSurface } from "./cardStyles";
import { Chip } from "./Chip";
import { Link } from "./Link";
import { Picture } from "./Picture";
import { TeamPlaque } from "./TeamPlaque";
import { tv } from "./tv";

import type { Copy, RecordText } from "@/core/copy";
import type { Route } from "next";
import type { ChipProps } from "./Chip";

/** A sponsor, a code constant with its logo under `/icons/sponsors/`, its short name shown where one is common. */
export type Sponsor = { name: RecordText; short?: RecordText; logo: string; href: string };

/** A club of the season, its `line` a fact under its name, such as its group. */
export type SchoolTile = {
  name: RecordText;
  plaque: RecordText;
  logo: string | null;
  href: Route;
  line?: Copy;
  chip?: ChipProps;
  muted?: boolean;
};

const grid = tv({
  slots: {
    root: "grid grid-cols-2 gap-2 @2xl:grid-cols-4",
    // The tile's edge and corners hold the link, which fills under the pointer and rings inside them.
    tile: `overflow-hidden ${cardSurface()}`,
    content: "text-sm font-medium",
    // The logo above the plaque where four tiles share less than 56 rem or two a phone, whose names need the width.
    marks: "flex shrink-0 items-center gap-1 @max-4xl:flex-col @4xl:gap-2",
  },
  variants: {
    kind: {
      // The name breaks at its own hyphens, one word wider than its tile inside itself, and is cut only beside a mark,
      // which leaves it too little width.
      school: { content: "flex min-h-11 items-center gap-2 px-2.5 py-1 pointer-coarse:min-h-12" },
      sponsor: { content: "grid content-start gap-2 p-2 text-center" },
    },
  },
});

export function SchoolTiles({ schools }: { schools: readonly SchoolTile[] }) {
  const slots = grid({ kind: "school" });
  return (
    <BlockBox>
      <ul
        role="list"
        className={slots.root()}>
        {schools.map((school) => (
          <li
            key={school.href}
            className={slots.tile()}>
            <Link
              href={school.href}
              placement="card">
              <span className={slots.content({ class: school.muted === true ? "text-fg-muted" : undefined })}>
                <span className={slots.marks()}>
                  <Picture
                    kind="team"
                    size={24}
                    id={school.logo}
                  />
                  <TeamPlaque
                    plaque={school.plaque}
                    muted={school.muted === true}
                  />
                </span>
                <span className="grid min-w-0 wrap-break-word hyphens-auto">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={school.chip === undefined ? "min-w-0" : "truncate"}>{school.name.record}</span>
                    {school.chip !== undefined && <Chip {...school.chip} />}
                  </span>
                  {school.line !== undefined && <span className="text-xs font-normal text-fg-muted">{school.line}</span>}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </BlockBox>
  );
}

export function SponsorTiles({ sponsors }: { sponsors: readonly Sponsor[] }) {
  const slots = grid({ kind: "sponsor" });
  return (
    <BlockBox>
      <ul
        role="list"
        className={slots.root()}>
        {sponsors.map((sponsor) => (
          <li
            key={sponsor.href}
            className={slots.tile()}>
            <Link
              href={sponsor.href}
              placement="card"
              sponsored>
              <span
                title={sponsor.name.record}
                className={slots.content()}>
                {/* A white plate in both themes, so a logo keeps its own colours on the dark one. */}
                <span className="relative block h-16 rounded-md bg-bg-logo">
                  <Image
                    src={sponsor.logo}
                    alt={sponsor.name.record}
                    fill
                    sizes="12rem"
                    className="object-contain p-2"
                  />
                </span>
                <span
                  aria-hidden
                  className="block truncate">
                  {(sponsor.short ?? sponsor.name).record}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </BlockBox>
  );
}

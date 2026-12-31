import Image from "next/image";

import { BlockBox } from "./BlockBox";
import { cardSurface } from "./cardStyles";
import { Chip } from "./Chip";
import { CutText } from "./CutText";
import { Link } from "./Link";
import { Picture } from "./Picture";
import { TeamPlaque } from "./TeamPlaque";
import { tv } from "./tv";

import type { Copy, RecordText } from "@/core/copy";
import type { Sponsor } from "@/core/league";
import type { Route } from "next";
import type { ChipProps } from "./Chip";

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
    // One a row where enlarged text leaves two no room for a name.
    root: "grid grid-cols-2 gap-2 @max-[14rem]:grid-cols-1 @2xl:grid-cols-4",
    // The tile's edge and corners hold the link, which fills under the pointer and rings inside them.
    tile: `grid overflow-hidden ${cardSurface()}`,
    content: "text-sm font-medium",
    // The logo above the plaque where four tiles share less than 56 rem or two a phone, whose names need the width.
    marks: "flex shrink-0 items-center gap-1 @max-4xl:flex-col @4xl:gap-2",
  },
  variants: {
    kind: {
      // As tall as a name's two lines, so a long name leaves its tile and its row as tall as every other.
      school: { content: "flex h-full min-h-12 items-center gap-2 px-2.5 py-1" },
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
                {/* Only a word longer than „Frankfurt“ takes a hyphen of the browser's. */}
                <span className="grid min-w-0 wrap-break-word hyphens-auto [hyphenate-limit-chars:10]">
                  <span className="flex min-w-0 items-center gap-2">
                    <CutText
                      text={school.name.record}
                      className={school.chip === undefined ? "line-clamp-2" : "truncate"}
                    />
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

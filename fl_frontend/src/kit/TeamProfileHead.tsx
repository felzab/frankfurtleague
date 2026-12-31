import { cardSurface } from "./cardStyles";
import { ExpandableText } from "./ExpandableText";
import { Link } from "./Link";
import { TeamPlaque } from "./TeamPlaque";

import type { Copy, RecordText } from "@/core/copy";
import type { ReactElement } from "react";

const box = cardSurface({ class: "@container grid gap-3 p-4" });

/**
 * A club's head over its read page, in a module of its own so a read page with no club head ships none of the
 * description's client code; its name is no heading, since the page's own title names the club.
 */
export function TeamProfileHead({
  logo,
  plaque,
  name,
  website,
  school,
  address,
  map,
  description,
}: {
  /** The club's logo at 64 px, whose press the page brings. */
  logo: ReactElement;
  plaque: RecordText;
  name: RecordText;
  website: `https://${string}` | null;
  school: RecordText;
  address: Copy;
  map: `https://${string}`;
  description: RecordText;
}) {
  return (
    <div className={box}>
      {/* The words go under the logo where enlarged text leaves them no room beside it. */}
      <div className="flex min-w-0 items-center gap-4 @max-[11rem]:flex-wrap">
        {logo}
        <div className="grid min-w-0 gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <TeamPlaque plaque={plaque} />
            <span className="min-w-0 text-base font-semibold break-words">
              {website === null ? (
                name.record
              ) : (
                <Link
                  href={website}
                  placement="standalone"
                  label={name}
                />
              )}
            </span>
          </div>
          <div className="grid gap-0.5 text-sm">
            <span>{school.record}</span>
            <span>
              <Link
                href={map}
                placement="detail"
                label={address}
              />
            </span>
          </div>
        </div>
      </div>
      {description.record !== "" && <ExpandableText text={description} />}
    </div>
  );
}

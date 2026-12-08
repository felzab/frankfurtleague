import { cardSurface } from "./cardStyles";
import { Picture } from "./Picture";
import { TeamPlaque } from "./TeamPlaque";
import { tv } from "./tv";

import type { RecordText } from "@/core/copy";

// The box, the plaque's gap and the name's size are `TeamProfileHead`'s, so a club is headed alike on its public page and in
// its own area.
const teamHead = tv({
  slots: {
    root: cardSurface({ class: "flex min-w-0 items-center gap-3 p-4" }),
    name: "min-w-0 text-base font-semibold break-words",
  },
});

/**
 * A team's head over its own Übersicht, its name wrapping where it is long, since nothing else in the area spells it
 * out and what a cut name hides no touch can reach.
 */
export function TeamHead({ logo, plaque, name }: { logo: string | null; plaque: RecordText; name: RecordText }) {
  const s = teamHead();
  return (
    <div className={s.root()}>
      <Picture
        kind="team"
        size={40}
        id={logo}
      />
      <TeamPlaque plaque={plaque} />
      <h2 className={s.name()}>{name.record}</h2>
    </div>
  );
}

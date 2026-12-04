import { RailPage } from "./RailFrame";
import { RailCardBody } from "./StatusCard";

import type { RailPageHead } from "./RailFrame";
import type { RailCard } from "./StatusCard";

/** The status template in the rail frames, the strip carrying the page's title and the card the end's where they differ. */
export function StatusPage(props: { card: RailCard } & Omit<RailPageHead, "chip" | "action">) {
  return (
    <RailPage
      scope={props.scope}
      title={props.title}>
      <RailCardBody
        card={props.card}
        scope={props.scope}
      />
    </RailPage>
  );
}

import { SERVER_COPY } from "@/core/serverCopy";
import { SpielPopupEnd } from "@/kit/SpielHead";
import { TO_HOME } from "@/kit/StatusCard";

/**
 * A segment's not-found boundary wraps its `children` alone, so the root's never catches a throw inside this slot, and a
 * match deleted after its row was drawn would otherwise open no pop-up.
 */
export default function NoPopupFound() {
  return (
    <SpielPopupEnd
      tone="info"
      title={SERVER_COPY.notFound}
      next={TO_HOME}
    />
  );
}

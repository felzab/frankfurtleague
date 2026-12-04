import { SERVER_COPY } from "@/core/serverCopy";
import { ClassicStatusPage, TO_HOME } from "@/kit/StatusCard";

/** The root's not-found page stands above this layout and draws no frame, so a classic page's `notFound()` is answered here. */
export default function ClassicNotFound() {
  return (
    <ClassicStatusPage
      tone="info"
      title={SERVER_COPY.notFound}
      next={TO_HOME}
    />
  );
}

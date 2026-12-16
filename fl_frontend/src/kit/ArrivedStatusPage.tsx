import { ClassicPage, ClassicTitle } from "./ClassicPage";
import { FocusOnArrival } from "./FocusOnArrival";
import { StatusCardBody } from "./StatusCard";

import type { StatusCardProps } from "./StatusCard";

/** The status template as the end an answer leads to, its title taking the focus from the form that left. */
export function ArrivedStatusPage({ title, ...card }: StatusCardProps) {
  return (
    // The card inside the page takes the focus: an element around the page itself would stand above its fade, which React
    // then never starts.
    <ClassicPage width="card">
      <FocusOnArrival>
        <StatusCardBody
          {...card}
          title={<ClassicTitle text={title} />}
        />
      </FocusOnArrival>
    </ClassicPage>
  );
}

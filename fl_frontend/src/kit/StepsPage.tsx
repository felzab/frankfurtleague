import { formColumn, RailPage } from "./RailFrame";

import type { ReactNode } from "react";
import type { PageTitle } from "./RailFrame";

/**
 * A run over several records in the editor's column, each taken in turn and then confirmed once: the title in the strip,
 * and under it the step the run stands at, `StepCard` or `CheckStep`.
 */
export function StepsPage({ title, children }: { title: PageTitle; children: ReactNode }) {
  return (
    <RailPage
      scope="area"
      title={title}>
      <div className={formColumn()}>{children}</div>
    </RailPage>
  );
}

import { formColumn, RailPage } from "./RailFrame";

import type { ReactElement } from "react";
import type { PageTitle } from "./RailFrame";

/**
 * A run over several records in the editor's column, each taken in turn and then confirmed once: the title in the strip,
 * and under it the step the run stands at, `StepCard` or `CheckStep`.
 */
export async function StepsPage({ title, steps }: { title: PageTitle; steps: Promise<ReactElement> }) {
  const step = await steps;
  return (
    <RailPage
      scope="area"
      title={title}>
      <div className={formColumn()}>{step}</div>
    </RailPage>
  );
}

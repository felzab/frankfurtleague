import { QuestionForm } from "./QuestionForm";
import { RailPage } from "./RailFrame";

import type { ComponentProps } from "react";
import type { PageTitle } from "./RailFrame";

/** A page that is one question, its form under the title with nothing listed beside it. */
export function QuestionPage<Input>({ title, ...form }: ComponentProps<typeof QuestionForm<Input>> & { title: PageTitle }) {
  return (
    <RailPage
      scope="area"
      title={title}>
      <QuestionForm {...form} />
    </RailPage>
  );
}

import { CardFold } from "./CardFold";
import { Run } from "./Link";

import type { Copy } from "@/core/copy";
import type { ProseText } from "./Link";

type Question = {
  question: Copy;
  answer: ProseText;
};

/** A section's questions, each folding its answer on its own, so opening one never moves the one just pressed. */
export function QuestionFolds({ items }: { items: ReadonlyArray<Question> }) {
  return (
    <div className="grid gap-3 print:block print:*:mb-3">
      {items.map(({ question, answer }) => (
        <CardFold
          key={question}
          title={question}
          level={3}>
          {/* The padding is the paragraph's, since a folded body still draws its own. */}
          <p className="max-w-measure p-4 text-sm">
            <Run text={answer} />
          </p>
        </CardFold>
      ))}
    </div>
  );
}

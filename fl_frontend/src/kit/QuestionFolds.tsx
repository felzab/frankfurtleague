import { CardFold } from "./CardFold";
import { Link } from "./Link";

import type { Copy, TextLink } from "@/core/copy";

type Question = {
  question: Copy;
  /** The answer in reading order, a link set inside its words. */
  answer: ReadonlyArray<Copy | TextLink>;
};

/** A section's questions, each folding its answer on its own, so opening one never moves the one just pressed. */
export function QuestionFolds({ items }: { items: ReadonlyArray<Question> }) {
  return (
    <div className="grid gap-3">
      {items.map(({ question, answer }) => (
        <CardFold
          key={question}
          title={question}
          level={3}>
          {/* The padding is the paragraph's, since a folded body still draws its own. */}
          <p className="max-w-measure p-4 text-sm">
            {answer.map((part) =>
              typeof part === "string" ? (
                part
              ) : (
                <Link
                  key={part.href}
                  href={part.href}
                  placement="text"
                  label={part.label}
                />
              ),
            )}
          </p>
        </CardFold>
      ))}
    </div>
  );
}

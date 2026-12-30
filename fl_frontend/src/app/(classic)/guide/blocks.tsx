import { KONTAKT_LINK } from "@/core/brand";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { PERSON_LIFETIME } from "@/core/sessionLifetimes";
import { CODE_VALIDITY_MINUTES } from "@/core/signInCode";
import { DAY_MS } from "@/core/timeUnits";
import { QuestionFolds } from "@/kit/QuestionFolds";

import type { Copy } from "@/core/copy";
import type { ProseText } from "@/kit/Link";
import type { ProseBlock, ProseSection } from "@/kit/Prose";
import type { ComponentProps } from "react";

const { signIn, questions } = SERVER_COPY.guide;

export const paragraph = (...text: ProseText): ProseBlock => ({ kind: "paragraph", text });
export const list = (items: readonly Copy[]): ProseBlock => ({ kind: "list", items: items.map((item) => [item]) });
export const steps = (...items: readonly (Copy | ProseText)[]): ProseBlock => ({
  kind: "steps",
  items: items.map((item) => (typeof item === "string" ? [item] : item)),
});

/** How a reader of either guide signs in, `reader` naming the address each is known by. */
export const signInSection = (reader: "kontakt" | "spieler", ...after: readonly ProseBlock[]): ProseSection => ({
  heading: signIn.heading,
  blocks: [
    steps(signIn.address[reader]({ href: ROUTES.signIn.path(), label: ROUTES.signIn.title }), signIn.send, signIn.type(CODE_VALIDITY_MINUTES)),
    ...after,
    paragraph(signIn.stays(PERSON_LIFETIME.idle / DAY_MS, PERSON_LIFETIME.absolute / DAY_MS)),
  ],
});

/** Each guide's own questions, then the two both end on. */
export const questionsSection = (...items: ComponentProps<typeof QuestionFolds>["items"]): ProseSection => ({
  eyebrow: questions.eyebrow,
  heading: questions.heading,
  blocks: [
    {
      kind: "placed",
      part: (
        <QuestionFolds
          items={[
            ...items,
            {
              question: questions.address.question,
              answer: questions.address.answer({ href: ROUTES.accountSignIn.path(), label: ROUTES.accountSignIn.title }),
            },
            { question: questions.other.question, answer: questions.other.answer(KONTAKT_LINK) },
          ]}
        />
      ),
    },
  ],
});

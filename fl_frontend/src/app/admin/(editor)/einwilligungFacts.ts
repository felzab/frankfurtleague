import { ADMIN_COPY } from "@/core/copy/admin";
import { FLEinwilligungChoice } from "@/core/generated/client/types";

import type { FLPersonChoices, FLSeatChoices } from "@/core/generated/client/types";
import type { Fact } from "@/kit/Facts";

const WORDS = ADMIN_COPY.einwilligung;

/** Each consent the person was asked, answered by yes or no. */
export const einwilligungFacts = (given: FLPersonChoices | FLSeatChoices): Fact[] =>
  Object.values(FLEinwilligungChoice).flatMap((choice) => {
    const answer = (given as Readonly<Partial<Record<FLEinwilligungChoice, boolean>>>)[choice];
    return answer === undefined ? [] : [{ label: WORDS.choice[choice], value: answer ? WORDS.yes : WORDS.no }];
  });

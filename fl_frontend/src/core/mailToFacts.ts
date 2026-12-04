import { ADMIN_COPY } from "@/core/copy/admin";
import { formatList } from "@/core/format";

/**
 * A question's „E-Mail an“ fact: the parties its act mails, in their names' order as every question lists them, and
 * none where the act mails nobody, so the question names no mail that is never sent.
 */
export function mailToFacts(names: readonly string[]) {
  const sorted = names.toSorted((one, other) => one.localeCompare(other, "de"));
  return sorted.length === 0 ? [] : [{ label: ADMIN_COPY.facts.mailTo, value: { record: formatList(sorted) } }];
}

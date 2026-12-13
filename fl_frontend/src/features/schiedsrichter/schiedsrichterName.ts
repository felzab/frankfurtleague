import type { Words } from "@/core/copy";
import type { FLSchiedsrichterAdminRow } from "@/core/generated/client/types";
import type { AddressText } from "@/kit/AddressWords";

/** A referee's name, which the reads serve as the address they were entered by until they confirm. */
export function schiedsrichterName({ name, state }: Pick<FLSchiedsrichterAdminRow, "name" | "state">): Words | AddressText {
  return state === "confirmed" ? { record: name } : { record: name, address: true };
}

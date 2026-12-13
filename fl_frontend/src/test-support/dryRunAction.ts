import type { ActionAnswer, DryRunAction } from "@/core/action";

/** A case's own act as a touched act's dry-run action: the mark is the type's alone, which only the action builder gives. */
export const dryRunAction = <Value>(
  run: (formData: FormData, dryRun?: boolean) => Promise<ActionAnswer<Value>>,
): DryRunAction<FormData, Value> => run as DryRunAction<FormData, Value>;

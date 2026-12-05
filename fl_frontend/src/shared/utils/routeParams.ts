import { notFound } from "next/navigation";

import { CustomObjectIdStringSchema } from "@/core/objectId";

/**
 * Parsed, not cast: nothing checks what an id segment holds, and an arbitrary one would become a backend request and a
 * `use cache` entry per variant.
 */
export async function objectIdParamOf<TKey extends string>(paramsPromise: Promise<Record<TKey, string>>, key: TKey): Promise<string | null> {
  const parsed = CustomObjectIdStringSchema.safeParse((await paramsPromise)[key]);
  return parsed.success ? parsed.data : null;
}

/** An id segment, or not-found: no fallback record exists for these routes, so a bad value ends the render there. */
export async function resolveObjectIdParam<TKey extends string>(paramsPromise: Promise<Record<TKey, string>>, key: TKey): Promise<string> {
  const id = await objectIdParamOf(paramsPromise, key);
  if (id === null) notFound();

  return id;
}

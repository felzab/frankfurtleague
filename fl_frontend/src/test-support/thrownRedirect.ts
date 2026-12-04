/** A redirect Next threw: where it sends, how it replaces the history entry, and its status. */
export type ThrownRedirect = { readonly address: string; readonly type: string; readonly status: number };

/**
 * The redirect `pending` throws, parsed here off the digest `NEXT_REDIRECT;<type>;<address>;<status>;`, whose one reader
 * Next keeps in a private build path and whose address may hold a semicolon, anything else thrown on rather than read.
 */
export async function thrownRedirect(pending: Promise<unknown>): Promise<ThrownRedirect> {
  const thrown: unknown = await pending.then(
    () => {
      throw new Error("answered rather than redirected");
    },
    (error: unknown) => error,
  );
  const digest: unknown = thrown instanceof Error && "digest" in thrown ? thrown.digest : undefined;
  const parts = typeof digest === "string" ? digest.split(";") : [];
  if (parts[0] !== "NEXT_REDIRECT" || parts.length < 5) throw thrown;
  return { type: parts[1] ?? "", address: parts.slice(2, -2).join(";"), status: Number(parts.at(-2)) };
}

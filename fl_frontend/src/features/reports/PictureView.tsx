import { COPY } from "@/core/copy/shared";
import { Picture } from "@/kit/Picture";
import { PictureGrid } from "@/kit/PictureGrid";
import { PicturePress } from "@/kit/PictureViewer";

import type { Words } from "@/core/copy";

/**
 * A person's picture in a row, or a club's at the head of its page, that opens large; one with no picture shows the
 * default, with nothing to press.
 */
export function PictureView({
  kind,
  id,
  name,
}: {
  kind: "spieler" | "team";
  id: string | null;
  /** Whose picture it is, which names the press. */
  name: Words;
}) {
  const mark = (
    <Picture
      kind={kind}
      id={id}
      size={kind === "team" ? 64 : 32}
    />
  );
  if (id === null) return mark;
  return (
    <PicturePress
      kind={kind}
      picture={{ id, label: kind === "team" ? COPY.shared.logoOf(name) : COPY.shared.photoOf(name) }}>
      {mark}
    </PicturePress>
  );
}

/** A match's pictures, each opening large among the others. */
export function SpielPictures({ ids }: { ids: readonly string[] }) {
  return <PictureGrid pictures={ids.map((id) => ({ id }))} />;
}

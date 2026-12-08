import { boxRulesOf } from "@/core/action";
import { frontend_config } from "@/core/config";
import { COPY } from "@/core/copy/shared";
import { ActScope } from "@/kit/DialogOverlay";
import { Picture } from "@/kit/Picture";
import { PictureGrid } from "@/kit/PictureGrid";
import { PicturePress } from "@/kit/PictureViewer";

import { reportPicture } from "./reportActs";
import { ReportDialog } from "./ReportDialog";

import type { Words } from "@/core/copy";

/** „Melden“ for one picture, the bot check's key read while rendering, since a prerendered shell holds the build's, which is none. */
function reportAct(id: string, noun: "photo" | "logo") {
  return (
    <ReportDialog
      id={id}
      noun={noun}
      rules={boxRulesOf(reportPicture)}
      siteKey={frontend_config.TURNSTILE_SITE_KEY}
    />
  );
}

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
  const isLogo = kind === "team";
  return (
    <PicturePress
      kind={kind}
      picture={{ id, label: isLogo ? COPY.shared.logoOf(name) : COPY.shared.photoOf(name), act: reportAct(id, isLogo ? "logo" : "photo") }}>
      {mark}
    </PicturePress>
  );
}

/** A match's pictures, each opening large among the others. */
export function SpielPictures({ ids }: { ids: readonly string[] }) {
  return (
    // A report takes its picture's tile away, so the focus goes to the first tile left.
    <ActScope>
      <PictureGrid pictures={ids.map((id) => ({ id, act: reportAct(id, "photo") }))} />
    </ActScope>
  );
}

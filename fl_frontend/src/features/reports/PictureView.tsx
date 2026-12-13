import { boxRulesOf } from "@/core/action";
import { frontend_config } from "@/core/config";
import { COPY } from "@/core/copy/shared";
import { Picture } from "@/kit/Picture";
import { PictureGrid } from "@/kit/PictureGrid";
import { PicturePress } from "@/kit/PictureViewer";

import { reportPicture } from "./reportActs";
import { ReportDialog } from "./ReportDialog";

import type { Words } from "@/core/copy";
import type { ViewedPicture } from "@/kit/PictureViewer";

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

/** A person's photo or a club's logo as the viewer shows it: named by whose it is, its „Melden“ under it. */
export function viewedPicture(kind: "spieler" | "team", id: string, name: Words): ViewedPicture {
  const isLogo = kind === "team";
  return { id, label: isLogo ? COPY.shared.logoOf(name) : COPY.shared.photoOf(name), act: reportAct(id, isLogo ? "logo" : "photo") };
}

export function PictureView({ kind, id, name }: { kind: "spieler" | "team"; id: string | null; name: Words }) {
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
      picture={viewedPicture(kind, id, name)}>
      {mark}
    </PicturePress>
  );
}

export function SpielPictures({ ids }: { ids: readonly string[] }) {
  return <PictureGrid pictures={ids.map((id) => ({ id, act: reportAct(id, "photo") }))} />;
}

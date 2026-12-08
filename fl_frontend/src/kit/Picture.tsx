import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";

import { tv } from "./tv";

/** Whose reader a hidden picture is served to as well: its owner, or the administration. */
type HiddenView = "own" | "admin";

/** A picture's address, `preview` for its small copy, which the owner's own view does not serve. */
export function pictureAddress(id: string, { view, preview = false }: { view?: HiddenView; preview?: boolean } = {}) {
  const query = new URLSearchParams({ ...(view === undefined ? {} : { view }), ...(preview ? { preview: "true" } : {}) }).toString();
  return query === "" ? ROUTES.photo.path(id) : `${ROUTES.photo.path(id)}?${query}`;
}

/** The mark's frame, which the upload's preview stands in too, so it shows the picture as the site will. */
export const pictureFrame = tv({
  base: "relative inline-flex shrink-0 overflow-hidden bg-bg-muted text-fg-muted",
  variants: {
    // A person is round and a club square, as Primer and Atlassian draw them.
    kind: { spieler: "rounded-full", team: "rounded-lg", spiel: "" },
    size: {
      24: "size-6",
      32: "size-8",
      40: "size-10",
      64: "size-16",
      96: "size-24",
      // Uncut, since an administrator judges the whole picture.
      report: "aspect-square w-full max-w-popover rounded-lg",
    },
    dimmed: { true: "opacity-40" },
  },
  compoundVariants: [
    { kind: "team", size: [24, 32], class: "rounded-md" },
    { kind: "spiel", size: "report", class: "aspect-4/3 max-w-none" },
  ],
});

const DEFAULTS = {
  spieler: (
    <svg
      viewBox="0 0 32 32"
      className="size-full fill-current opacity-60">
      <circle
        cx="16"
        cy="12.6"
        r="5.6"
      />
      <path d="M4.2 33c.9-7.6 5.8-11.4 11.8-11.4S26.9 25.4 27.8 33z" />
    </svg>
  ),
  team: (
    <svg
      viewBox="0 0 64 64"
      className="size-full fill-current opacity-60">
      <path d="M32 13 L47 18 V31 C47 40.5 41 47 32 51 C23 47 17 40.5 17 31 V18 Z" />
    </svg>
  ),
  spiel: null,
};

type PictureProps = {
  /** `null` draws the silhouette or the shield alone. */
  id: string | null;
  view?: HiddenView;
  /** A picture that is not on the site, as its box shows it. */
  dimmed?: boolean;
} & (
  | { kind: "spieler" | "team"; size: 24 | 32 | 40 | 64 | 96 }
  /** A report's own page, where the picture is what the page is about and so is named. */
  | { kind: "spieler" | "team" | "spiel"; size: "report" }
);

/**
 * A person's or a club's picture, laid as a background over its default, since a background answering 404 draws nothing
 * where an image would draw its broken mark.
 */
export function Picture({ id, kind, size, view, dimmed = false }: PictureProps) {
  const named =
    size === "report" ? { role: "img", "aria-label": kind === "team" ? COPY.shared.logo : COPY.shared.photo } : { "aria-hidden": true };
  const address = id === null ? null : pictureAddress(id, { view, preview: size !== "report" && view !== "own" });
  return (
    <span
      {...named}
      className={pictureFrame({ kind, size, dimmed })}>
      {DEFAULTS[kind]}
      {address !== null && (
        <span
          // The hairline gives a logo's white ground its edge on a white card.
          className={`absolute inset-0 rounded-[inherit] bg-contain bg-center bg-no-repeat ${kind === "team" ? "inset-ring inset-ring-border" : ""}`}
          style={{ backgroundImage: `url("${address}")` }}
        />
      )}
    </span>
  );
}

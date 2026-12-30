import { COPY } from "@/core/copy/shared";

import { buttonLook } from "./buttonStyles";

/** The page's `main`, which the root's skip link leads to. */
export const MAIN_ID = "main";

/** The first stop of the Tab key, past the frame's links to the page's content, and seen only while it holds the focus. */
export function SkipLink() {
  return (
    <a
      href={`#${MAIN_ID}`}
      data-kit-focus="ring"
      className={buttonLook({ look: "primary", host: "link", class: "fixed start-4 top-2 z-50 not-focus:sr-only" })}>
      {COPY.template.toContent}
    </a>
  );
}

import { ViewTransition } from "react";

import type { ReactNode } from "react";

/**
 * A page that fades on a navigation, held by no element of the page around it, since React starts the fade only where
 * no DOM element of the arriving or leaving subtree stands above it.
 */
export function PageFade({ children }: { children: ReactNode }) {
  return (
    <ViewTransition
      // A change inside the page, such as a save's answer, stays still.
      default="none"
      // Names each element at its top over any stylesheet's name, so a part keeping its own, as the title strip, stands beside it.
      enter="auto"
      exit="auto">
      {children}
    </ViewTransition>
  );
}

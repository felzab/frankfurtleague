import { Classic } from "./Classic";

import type { ReactNode } from "react";

/** A match row on the landing opens its pop-up in the root layout's slot, which serves every frame, so this one holds none. */
export default function ClassicLayout({ children }: { children: ReactNode }) {
  return <Classic>{children}</Classic>;
}

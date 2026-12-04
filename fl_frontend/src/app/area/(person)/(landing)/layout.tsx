import { PersonFrame } from "../PersonFrame";

import type { ReactNode } from "react";

export default function LandingLayout({ children }: { children: ReactNode }) {
  return <PersonFrame place="landing">{children}</PersonFrame>;
}

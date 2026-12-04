import { PersonFrame } from "../PersonFrame";

import type { ReactNode } from "react";

export default function SchiedsrichterLayout({ children }: { children: ReactNode }) {
  return <PersonFrame place="schiedsrichter">{children}</PersonFrame>;
}

import { PersonFrame } from "../PersonFrame";

import type { ReactNode } from "react";

export default function SpielerLayout({ children }: { children: ReactNode }) {
  return <PersonFrame place="spieler">{children}</PersonFrame>;
}

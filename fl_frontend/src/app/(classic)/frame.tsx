import { INSTAGRAM_URL, THREADS_URL } from "@/core/brand";
import { COPY } from "@/core/copy/shared";
import { LEGAL_PAGES, LIGA_PAGES, ROUTES, SAISONLESS_PAGES } from "@/core/routes";
import { SPONSORS } from "@/features/meta/constants";
import { ClassicFrame } from "@/kit/ClassicFrame";

import type { HeaderLink } from "@/kit/HeaderLinks";
import type { ReactNode } from "react";

const ABOUT = { label: ROUTES.about.title, href: ROUTES.about.path() };
const CONTACT = { label: ROUTES.contact.title, href: ROUTES.contact.path() };

const SAISON_LINKS: ReadonlyArray<HeaderLink> = SAISONLESS_PAGES.map(({ route, page }) => ({
  label: ROUTES[page].title,
  href: ROUTES[route].path(),
}));

/** The application's link is its address naming no season, which answers in every state of the window. */
export const LIGA_LINKS: ReadonlyArray<HeaderLink> = [
  ...LIGA_PAGES.map((page) => ({ label: ROUTES[page].title, href: ROUTES[page].path() })),
  { label: COPY.shared.bewerbung, href: ROUTES.bewerbungRoot.path() },
  { label: COPY.template.account, href: ROUTES.signIn.path() },
];

export const LEGAL_LINKS: ReadonlyArray<HeaderLink> = LEGAL_PAGES.map((page) => ({ label: ROUTES[page].title, href: ROUTES[page].path() }));

/** `/saisons` finds the season on arrival, so the header's first entry is a fixed link and nothing in the band waits on a read. */
const SAISON = { label: COPY.shared.saison, href: ROUTES.saisons.path() };

export function Classic({ children }: { children: ReactNode }) {
  return (
    <ClassicFrame
      links={[SAISON, ABOUT, CONTACT]}
      signIn={ROUTES.signIn.path()}
      saison={SAISON_LINKS}
      liga={LIGA_LINKS}
      legal={[...LEGAL_LINKS, { label: ROUTES.sitemap.title, href: ROUTES.sitemap.path() }]}
      social={{ instagram: INSTAGRAM_URL, threads: THREADS_URL }}
      sponsors={SPONSORS}>
      {children}
    </ClassicFrame>
  );
}

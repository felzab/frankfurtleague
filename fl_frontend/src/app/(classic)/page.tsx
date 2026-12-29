import { connection } from "next/server";

import { CONFIRMATION_DEADLINE_DAYS } from "@/core/bounds";
import { INSTAGRAM_URL, KONTAKT_MAILTO, THREADS_URL } from "@/core/brand";
import { COPY } from "@/core/copy/shared";
import { dayOf, formatNumber } from "@/core/format";
import { SPONSORS } from "@/core/league";
import { JOIN_SECTION, QUESTIONS_SECTION, ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { Doors } from "@/kit/Doors";
import { EmptyBox } from "@/kit/EmptyState";
import { OrganizationJsonLd } from "@/kit/JsonLd";
import { LandingPage } from "@/kit/LandingPage";
import { LandingSection } from "@/kit/LandingSection";
import { SaisonBlock } from "@/kit/SaisonBlock";
import { StatTiles } from "@/kit/StatTiles";
import { Steps } from "@/kit/Steps";
import { SchoolTiles, SponsorTiles } from "@/kit/TileGrid";
import { pageMetadata } from "@/shared/utils/metadata";

import { readLanding, stateOf } from "./landing";
import { OrganisersSection, PillarsSection, SaisonSection } from "./LeagueSections";

import type { FLBewerbungWindow, FLLandingResponse } from "@/core/generated/client/types";
import type { LandingContent } from "@/kit/LandingPage";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import type { LandingSaison } from "./landing";

const words = SERVER_COPY.landing;

/** The band words a window that takes no application today as the season's Bewerbung card does, in a sentence. */
const STAGE = SERVER_COPY.saison.stage;

export const metadata = pageMetadata(ROUTES.home, { description: SERVER_COPY.description.home });

const ABOUT = { label: COPY.page.about, href: ROUTES.about.path() };

const DOORS = {
  eyebrow: words.doors.eyebrow,
  more: { label: COPY.page.contact, href: ROUTES.contact.path() },
  question: {
    ...words.doors.question,
    link: { label: words.questions.title, href: `${ROUTES.about.path()}#${QUESTIONS_SECTION}` },
    email: { label: COPY.shared.email, href: KONTAKT_MAILTO },
    instagram: INSTAGRAM_URL,
    threads: THREADS_URL,
  },
} satisfies Pick<ComponentProps<typeof Doors>, "eyebrow" | "more" | "question">;

/** The landing's read, on a request: the countdown seeds from the server's clock, and the build reaches no backend. */
async function readOnRequest(): Promise<FLLandingResponse> {
  await connection();
  return readLanding();
}

function asideOf(saison: LandingSaison | null, window: FLBewerbungWindow | null): ReactElement {
  if (saison === null) {
    return window === null ? (
      <EmptyBox
        kind="none"
        plural={COPY.shared.saison}
      />
    ) : (
      <SaisonBlock
        title={COPY.shared.saisonName(window.saison_id)}
        state={{ kind: "window", apply: ROUTES.bewerbungRoot.path() }}
      />
    );
  }
  return (
    <SaisonBlock
      title={COPY.shared.saisonName(saison.id)}
      state={stateOf(saison)}
    />
  );
}

async function heroOf(read: Promise<FLLandingResponse>): Promise<LandingContent> {
  const { saison, bewerbung_window: window } = await read;
  return {
    primary:
      saison === null
        ? { label: words.toSaisons, href: ROUTES.saisons.path() }
        : { label: words.toSpielplan, href: ROUTES.spielplan.path(saison.id) },
    secondary: window === null ? ABOUT : { label: words.toBewerbung, href: ROUTES.bewerbungRoot.path() },
    aside: asideOf(saison, window),
  };
}

async function bandOf(read: Promise<FLLandingResponse>): ComponentProps<typeof Steps>["band"] {
  const { bewerbung_window: window, bewerbung_opens_on: opensOn } = await read;
  if (window !== null) {
    return {
      open: true,
      sentence: words.saison.window(dayOf(window.end), new Date(window.starts_at)),
      act: { label: words.toBewerbung, href: ROUTES.bewerbungRoot.path() },
    };
  }
  if (opensOn !== null) return { open: false, sentence: STAGE.bewerbungOpensOn(dayOf(opensOn)), act: ABOUT };
  return { open: false, sentence: STAGE.bewerbungClosed, act: ABOUT };
}

async function FiguresSection({ read }: { read: Promise<FLLandingResponse> }) {
  const { counts } = await read;
  if (counts.count_saisons === 0) return null;
  return (
    <LandingSection
      eyebrow={words.figures.eyebrow}
      title={words.figures.title}>
      <StatTiles
        layout="four"
        items={[
          { label: COPY.page.adminSaisons, value: { record: formatNumber(counts.count_saisons) } },
          { label: COPY.shared.schulen, value: { record: formatNumber(counts.count_schulen) } },
          { label: COPY.page.spiele, value: { record: formatNumber(counts.count_spiele) } },
          { label: COPY.shared.tore, value: { record: formatNumber(counts.count_tore) } },
        ]}
      />
    </LandingSection>
  );
}

async function DoorsSection({ read }: { read: Promise<FLLandingResponse> }) {
  const { bewerbung_window: window } = await read;
  return (
    <Doors
      {...DOORS}
      school={
        window === null
          ? undefined
          : {
              title: words.doors.school.title,
              // Each element states one fact: the door says that the window is open, and the window's closing date stands
              // on the join band and on the season card, not on the door.
              text: words.join.opened,
              act: { label: words.toBewerbung, href: ROUTES.bewerbungRoot.path() },
            }
      }
    />
  );
}

async function SchoolsSection({ read }: { read: Promise<FLLandingResponse> }) {
  const { saison } = await read;
  if (saison === null || saison.teams.length === 0) return null;
  return (
    <LandingSection
      eyebrow={words.schools.eyebrow}
      title={words.schools.title(saison.id)}
      more={{ label: COPY.page.teams, href: ROUTES.teams.path(saison.id) }}>
      <SchoolTiles
        schools={saison.teams.map((team) => ({
          name: { record: team.name },
          plaque: { record: team.shorthand },
          logo: team.logo_id,
          href: ROUTES.team.path(saison.id, team.id),
        }))}
      />
    </LandingSection>
  );
}

function sectionsOf(read: Promise<FLLandingResponse>): ReactNode {
  return (
    <>
      <PillarsSection />
      <LandingSection
        eyebrow={words.join.eyebrow}
        title={words.join.title}
        anchor={JOIN_SECTION}>
        <Steps
          items={[
            words.join.apply,
            { title: words.join.confirm.title, text: words.join.confirm.text(CONFIRMATION_DEADLINE_DAYS) },
            words.join.decision,
            words.join.register,
          ]}
          band={bandOf(read)}
        />
      </LandingSection>
      <SaisonSection />
      <FiguresSection read={read} />
      <OrganisersSection more={ABOUT} />
      <LandingSection
        eyebrow={words.sponsors.eyebrow}
        title={COPY.page.sponsors}
        more={{ label: COPY.page.sponsors, href: ROUTES.sponsors.path() }}>
        <SponsorTiles sponsors={SPONSORS} />
      </LandingSection>
      <DoorsSection read={read} />
      <SchoolsSection read={read} />
    </>
  );
}

export default function HomePage() {
  const read = readOnRequest();
  return (
    <>
      <OrganizationJsonLd />
      <LandingPage
        title={words.tagline}
        lead={words.lead}
        content={heroOf(read)}
        sections={sectionsOf(read)}
      />
    </>
  );
}

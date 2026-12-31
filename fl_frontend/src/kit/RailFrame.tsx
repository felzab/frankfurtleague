import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";
import { LEGAL_PAGES, ROUTES } from "@/core/routes";

import { AddressWords, addressWords, isAddress } from "./AddressWords";
import { Brand } from "./Brand";
import { Chip } from "./Chip";
import { AccountRow, BackControl, BandStart, BarPlaces, LeaveQuestion, MenuScope, RailEntries, ReadBack, SaisonScope } from "./FrameNav";
import { Icon } from "./Icon";
import { LeaveGuardProvider } from "./LeaveGuard";
import { frameLink, Link } from "./Link";
import { PageFade } from "./PageFade";
import { RailRoot, RailToggle, RailTooltip } from "./RailState";
import { RAIL_ID, railFade, railGlyph } from "./railStyles";
import { SaisonButton } from "./SaisonButton";
import { MAIN_ID } from "./SkipLink";
import { ThemeRow } from "./ThemeChoice";
import { ToastRegion } from "./Toast";
import { tv } from "./tv";
import { NavigationBar, NavigationLink, PageContent } from "./WholePage";

import type { Copy, Words } from "@/core/copy";
import type { Route } from "next";
import type { ReactElement, ReactNode } from "react";
import type { AddressText } from "./AddressWords";
import type { ChipProps } from "./Chip";
import type { AccountRead, FrameSaisons, RailGroup } from "./FrameNav";

/** The rail's foot: the account signed in, or „Konto“ leading to the sign-in where nobody is, with the theme under it. */
type RailFoot = { kind: "account"; account: AccountRead } | { kind: "signIn"; href: Route };

/** An area's own way back: its address, or a running read of it answering `null` where there is nowhere to go back to. */
type Back = Route | Promise<Route | null>;

/**
 * What stands at the start of the rail's head and of the phone's band: the logo, or an area's own way back in its
 * place, which the page arrives with; the logo stands where it answers none.
 */
function HeadStart({ back }: { back?: Back }) {
  const logo = <Brand ground="band" />;
  if (back === undefined) return logo;
  if (typeof back === "string") return <BackControl href={back} />;
  return (
    <ReadBack
      back={back}
      none={logo}
    />
  );
}

/** The phone bar's pages, by their entries' ids: up to four, „Mehr“ and the account taking the other places. */
type Bar = readonly [string] | readonly [string, string] | readonly [string, string, string] | readonly [string, string, string, string];

/** A frame's bottom bar, or an area's own way back, `Way`, which stands in place of the bar: never both. */
export type BarOrBack<Way> = { bar: Bar; back?: never } | { back: Way; bar?: never };

/**
 * The frame of every public season page and every signed-in area; an area's `back` stands „‹ Zurück“ in the logo's
 * place and leaves out the bottom bar.
 */
export function RailFrame({
  groups,
  bar,
  saison,
  foot,
  back,
  children,
}: {
  groups: ReadonlyArray<RailGroup>;
  /** The person's seasons, or those of each team they hold, for the season button and the entries that are a season's pages. */
  saison?: FrameSaisons;
  foot: RailFoot;
  children: ReactNode;
} & BarOrBack<Back>) {
  const account = foot.kind === "account" ? foot.account : undefined;
  // Signed out, the phone reaches „Konto“, the way to the sign-in, and the legal pages through „Mehr“ (the strip carries
  // them on desktop, the fourth from `xl`).
  const extra =
    foot.kind === "signIn"
      ? [
          { label: COPY.template.account, href: foot.href },
          ...LEGAL_PAGES.map((page) => ({ label: ROUTES[page].title, href: ROUTES[page].path() })),
        ]
      : [];
  const entries = groups.flatMap((group) => group.entries);

  // The menus read the address and the seasons, which no prerender knows: they arrive with the page they frame.
  const frame = (
    <MenuScope value={{ groups, bar: bar ?? [], extra, account }}>
      <LeaveGuardProvider>
        <RailRoot>
          {/* Clips its parts as its width changes: each keeps its words in flow, faded, so a screen reader
              still hears every name while the rail shows glyphs alone. */}
          <aside
            id={RAIL_ID}
            className="sticky top-0 hidden h-dvh flex-col overflow-hidden border-r border-border bg-bg-surface lg:flex">
            <div className="flex h-(--rail-strip) shrink-0 items-center bg-brand-solid px-6 text-on-brand [--focus-ring:var(--on-brand)]">
              <HeadStart back={back} />
            </div>
            <SaisonButton placement="rail" />
            <RailEntries groups={groups} />
            <div
              className={`grid shrink-0 gap-2 border-t border-border px-3 pt-2 pb-3 ${foot.kind === "account" ? "min-h-(--rail-foot)" : ""}`}>
              {foot.kind === "account" ? (
                <AccountRow account={foot.account} />
              ) : (
                <>
                  <RailTooltip label={COPY.template.account}>
                    <NavigationLink
                      href={foot.href}
                      data-kit-focus="ring"
                      className={frameLink({ tone: "rail", class: "gap-3 overflow-hidden" })}>
                      <span className={railGlyph()}>
                        <Icon
                          glyph="signin"
                          size={18}
                        />
                      </span>
                      <span className={railFade()}>{COPY.template.account}</span>
                    </NavigationLink>
                  </RailTooltip>
                  {/* Signed out, no account menu holds the theme, so it stands under „Konto“. */}
                  <ThemeRow place="rail" />
                </>
              )}
            </div>
          </aside>

          {/* Marked, so the root's scroll padding clears the band, the strip and the bars when the browser scrolls to the
              focus or a fragment. */}
          <div
            data-kit-frame="rail"
            className="flex min-h-dvh min-w-0 flex-col">
            <NavigationBar placement="rail" />
            {/* The strip's ground and hairline stand in the layout a navigation keeps mounted, so they hold still while
                the header a page lays over them changes. */}
            <div className="sticky top-0 z-10 hidden h-0 shrink-0 lg:block">
              <div className="absolute inset-x-0 top-0 h-(--rail-strip) border-b border-border bg-bg [view-transition-name:strip]" />
            </div>
            <RailColumn back={back}>{children}</RailColumn>
          </div>
          {/* Inside the rail's state, whose collapsed width its edge follows. */}
          <ToastRegion frame="rail" />
        </RailRoot>
        <LeaveQuestion />
      </LeaveGuardProvider>
    </MenuScope>
  );
  if (saison === undefined) return frame;
  // The season pages the menu lists, which a season switch from a record's page lands among: a team's in a team's frame.
  const scope =
    saison.teams === undefined
      ? { ...saison, pages: entries.flatMap((entry) => (entry.saison === undefined ? [] : [entry.saison])) }
      : { ...saison, pages: entries.flatMap((entry) => (entry.team === undefined ? [] : [entry.team])) };
  return <SaisonScope value={scope}>{frame}</SaisonScope>;
}

/**
 * A rail frame's column: the phone's band, the page, and the bottom bar, which gives way to a page's own bar alone, so
 * a status card at an editor's address keeps it.
 */
function RailColumn({ back, children }: { back?: Back; children: ReactNode }) {
  return (
    <div className="group/column contents">
      {/* The band and the bar are pictures of their own in a page's cross-fade, so the page scrolled under them is
          not drawn over them. */}
      <header className="@container sticky top-0 z-20 flex h-(--rail-band) shrink-0 items-center gap-2 bg-brand-solid px-4 text-on-brand [--focus-ring:var(--on-brand)] [view-transition-name:band] lg:hidden">
        {/* Chosen by the address on the client, since this layout stays mounted across a navigation. */}
        <BandStart start={<HeadStart back={back} />} />
        <SaisonButton placement="band" />
      </header>
      {/* The page's one `main` stands in the column a navigation keeps mounted, so a screen reader moving to it lands on
          the title. */}
      <main
        id={MAIN_ID}
        className="flex min-w-0 flex-1 flex-col">
        {children}
      </main>
      {back === undefined && (
        <div className="contents group-has-[[data-kit-page-bar]]/column:hidden">
          <BarPlaces />
        </div>
      )}
    </div>
  );
}

// The routes named by a fixed title; a record page is named by its record, a match by its two teams.
type TitledRoute = { [K in keyof typeof ROUTES]: (typeof ROUTES)[K]["title"] extends Copy ? K : never }[keyof typeof ROUTES];

/**
 * A page's name: its route's catalogue title, a match's two teams in the fixture's order, or a record's own name, an
 * address among them.
 */
export type PageTitle = { route: TitledRoute } | { route: "spiel"; team1: Words; team2: Words } | Words | AddressText;

function titleOf(title: PageTitle): string {
  if (typeof title === "string" || "record" in title) return textOf(title);
  if (title.route === "spiel") return ROUTES.spiel.title(title.team1, title.team2);
  return ROUTES[title.route].title;
}

const strip = tv({
  slots: {
    // Below `lg`, where a long title wraps, every part after the title stands centred on its first line rather than
    // on all its lines; the transparent hairline keeps the title centred as the strip's other parts are.
    head: "flex min-w-0 shrink-0 items-start gap-4 px-4 pt-4 [view-transition-name:title] max-lg:flex-wrap max-lg:gap-y-0 lg:sticky lg:top-0 lg:z-10 lg:h-(--rail-strip) lg:items-center lg:border-b lg:border-transparent lg:ps-8 lg:pe-8 lg:pt-0",
    // On a phone it grows from 6 rem to its own width, so the head's wrap moves the chips off the title's line only
    // where enlarged text leaves the title less beside them.
    heading: "min-w-0 font-heading tracking-display max-lg:max-w-max max-lg:flex-1 max-lg:basis-24",
    // The title, its first line lowered to the centre of the head's line where a control sets that line.
    first: "",
    chips: "flex min-h-lh max-w-full shrink-0 flex-wrap items-center gap-2",
    // On a phone a row of its own under the title, so the title keeps its chip beside it; the negative inset takes back
    // the link's own, lining its words up with the title's.
    link: "ms-auto flex shrink-0 max-lg:order-last max-lg:-ms-3 max-lg:basis-full",
  },
  variants: {
    // An address keeps its case and wraps by its parts on a phone; from `lg` it is cut on one line as every title, its
    // parts inline and its `<wbr>` hidden, since a browser still breaks at one under `nowrap`.
    address: {
      false: { heading: "break-words uppercase lg:truncate" },
      true: { heading: addressWords({ class: "lg:truncate lg:*:inline lg:[&_wbr]:hidden" }) },
    },
    // The chips' box takes the title's size too, so its `1lh` is the title's line.
    scope: {
      saison: {
        // Under a finger every season page's head takes the magnifier's 40-px line, so the content starts at one height
        // across the pages the bar moves between.
        head: "max-lg:pointer-coarse:min-h-14",
        heading: "text-2xl",
        first: "max-lg:pointer-coarse:pt-1",
        chips: "text-2xl max-lg:pointer-coarse:min-h-10",
      },
      area: { heading: "text-xl", chips: "text-xl" },
    },
    // A control after the title is never shorter than the title's line, so one line of the head is the control's.
    controls: {
      true: { chips: "min-h-8 pointer-coarse:min-h-10" },
      // A link alone shares the title's line from `lg` only; below it the link stands on its own row.
      link: { chips: "lg:min-h-8 lg:pointer-coarse:min-h-10" },
    },
  },
  compoundVariants: [
    // The title's first line drops by half what the control is taller: 2 px for a 28-px line beside 32, and 6 beside 40.
    { scope: "area", controls: true, class: { first: "max-lg:pt-0.5 max-lg:pointer-coarse:pt-1.5" } },
  ],
});

/** The column an editor and a read page set their blocks in, inside a rail page's content. */
export const formColumn = tv({ base: "mx-auto grid w-full max-w-form gap-6" });

/**
 * A rail page's title, in the desktop strip after the rail's toggle or on a phone heading the content, and its content.
 *
 * This frame and the classic one write the page's `h1` and `main`, and nothing else does.
 */
export function RailPage({
  scope,
  title,
  chip,
  flag,
  action,
  link,
  bar,
  children,
}: {
  scope: "saison" | "area";
  title: PageTitle;
  /** The record's status, directly after its name. */
  chip?: ChipProps;
  /** What that status leaves unsaid, after it; neither chip gives way on a phone, so the title wraps instead. */
  flag?: ChipProps;
  /** The page's one icon-only way on beside its title, such as the Spielplan's magnifier to the Spielsuche. */
  action?: ReactElement;
  /** A way to the record's public page, such as a match editor's to the match's own page; absent until it has one. */
  link?: { href: Route; label: Copy };
  /** The editor's bar, at the foot of the content from the rail's separator to the edge. */
  bar?: ReactElement;
  children: ReactNode;
}) {
  const {
    head,
    heading,
    first,
    chips,
    link: linkSlot,
  } = strip({
    scope,
    controls: action !== undefined ? true : link !== undefined ? "link" : false,
    address: isAddress(title),
  });
  return (
    <>
      {/* Beside the page's fade, never in it: the fade writes a name of its own over the name of whatever stands at its
          top. */}
      <header className={head()}>
        <RailToggle />
        <h1 className={heading({ class: first() })}>{isAddress(title) ? <AddressWords address={textOf(title)} /> : titleOf(title)}</h1>
        {chip !== undefined && (
          <span className={chips()}>
            <Chip {...chip} />
            {flag !== undefined && <Chip {...flag} />}
          </span>
        )}
        {action}
        {link !== undefined && (
          // A whole document, never Next's client navigation: the match's pop-up intercepts every client navigation to
          // its address, and the editor's way leads to the page itself.
          <span className={linkSlot()}>
            <Link
              href={link.href}
              placement="frame"
              fullPage
              label={link.label}
            />
          </span>
        )}
        {/* The legal pages, which no link standing on every page prefetches. */}
        {scope === "saison" && (
          <nav
            aria-label={COPY.template.legal}
            className="ms-auto hidden gap-1 lg:flex">
            {/* The fourth link waits for the width at which a match's title keeps its room beside it. */}
            {LEGAL_PAGES.map((page) => (
              <NavigationLink
                key={page}
                href={ROUTES[page].path()}
                prefetch={false}
                data-kit-focus="ring"
                className={frameLink({ tone: "strip", class: page === "spielordnung" ? "max-xl:hidden" : undefined })}>
                {ROUTES[page].title}
              </NavigationLink>
            ))}
          </nav>
        )}
      </header>
      <PageFade>
        <div className="@container flex w-full min-w-0 flex-1 flex-col px-4 pt-4 pb-8 overflow-anchor-none lg:px-8 lg:pt-8 lg:pb-12">
          <PageContent>
            <div className="mx-auto flex w-full max-w-content min-w-0 flex-1 flex-col gap-6 enlarged-words">{children}</div>
          </PageContent>
        </div>
      </PageFade>
      {/* Marked, so the column leaves out the bottom bar whose place the page's own bar takes. */}
      {bar !== undefined && (
        <div
          data-kit-page-bar
          className="contents">
          <PageContent>{bar}</PageContent>
        </div>
      )}
    </>
  );
}

/**
 * What a page hands a template for the strip: the area and the title, the status chip where the record has one, and
 * the way on beside the title where the page has one.
 */
export type RailPageHead = { scope: "saison" | "area"; title: PageTitle; chip?: ChipProps; action?: ReactElement };

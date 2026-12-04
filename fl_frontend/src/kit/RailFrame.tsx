import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";
import { LEGAL_PAGES, ROUTES } from "@/core/routes";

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
import { ThemeRow } from "./ThemeChoice";
import { ToastRegion } from "./Toast";
import { tv } from "./tv";
import { NavigationBar, NavigationLink, PageContent } from "./WholePage";

import type { Copy, Words } from "@/core/copy";
import type { Route } from "next";
import type { ReactElement, ReactNode } from "react";
import type { ChipProps } from "./Chip";
import type { AccountRead, FrameSaisons, RailGroup } from "./FrameNav";

/** The rail's foot: the account signed in, or „Konto“ leading to the sign-in where nobody is, with the theme under it. */
type RailFoot = { kind: "account"; account: AccountRead } | { kind: "signIn"; href: Route };

/**
 * An area's own way back: its address, or a read of it handed down running, as the seasons and the account are, which
 * answers `null` where the person has nowhere to go back to.
 */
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
 * The frame of every public season page and every signed-in area, which a layout places around its pages.
 *
 * `back` is an area's own way back, as Konto's: „‹ Zurück“ in the logo's place in the rail's head and in the
 * band, and no bottom bar. Where it is a read answering no address, the logo stands, and the area still has no bar.
 *
 * The phone's band and bar are the frame's, around every page and every boundary's card (`RailColumn`).
 *
 * Each page's template writes its title and its content through `RailPage`, inside the `main` that `RailColumn`
 * draws, so this frame and the classic one write the page's `h1` and `main`, and nothing else does.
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
  // Signed out, the phone reaches „Konto“, the way to the sign-in, and the legal pages through „Mehr“ (the strip carries them on desktop).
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
                // Drawn as an entry is, its glyph before its words: collapsed, the glyph alone stands centred
                // and the tooltip names it.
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

          {/* Marked, so the root's scroll padding clears the band, the strip and the bars: the browser scrolls the focus and
              a fragment's place between them. */}
          <div
            data-kit-frame="rail"
            className="flex min-h-dvh min-w-0 flex-col">
            <NavigationBar placement="rail" />
            {/* The strip's ground and its hairline, drawn here, in the layout a navigation keeps mounted, rather than
                by each page: they stand on every frame of a page's change, and only the header
                `RailPage` lays over them changes. A picture of its own in a page's cross-fade, as the band is. The
                sticky box takes no height, so the page's header stands in the same 48 px over the ground it holds. */}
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
 * A rail frame's column below 1024 px around its page, the band above it and the bottom bar under it. The band of a
 * page whose route belongs to another page, an editor's, an application's or one of Konto's, holds „‹ Zurück“ to it
 * in the logo's place (`BandStart`); an area's own `back` does the same for every page of the area, and no bottom bar
 * follows. A page with a bar of its own, an editor's save, stands it in the bottom bar's place, so the bottom bar
 * gives way to it there alone: a status card or a read page at an editor's address keeps the bottom bar, as the same
 * address's not-found card does. At every width the page stands in the `main` the column draws, its title at its head.
 */
function RailColumn({ back, children }: { back?: Back; children: ReactNode }) {
  return (
    <div className="group/column contents">
      {/* The band and the bar are pictures of their own in a page's cross-fade, so the page scrolled under them is
          not drawn over them (`tokens.css`). */}
      <header className="@container sticky top-0 z-20 flex h-(--rail-band) shrink-0 items-center gap-2 bg-brand-solid px-4 text-on-brand [--focus-ring:var(--on-brand)] [view-transition-name:band] lg:hidden">
        {/* Chosen by the address on the client, since this layout stays mounted across a navigation; the list's address
            needs the season the rail fills in, which the page arrives with. */}
        <BandStart start={<HeadStart back={back} />} />
        <SaisonButton placement="band" />
      </header>
      {/* The page's one `main`, its title and its content, here in the column a navigation keeps mounted rather than in
          `RailPage`, so a screen reader moving to it lands on the title. */}
      <main className="flex min-w-0 flex-1 flex-col">{children}</main>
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
 * A page's name: its route's catalogue title, a match's two teams in the fixture's order, or a record's own
 * name on its editor or read page, as the catalogue words it or as the record holds it.
 */
export type PageTitle = { route: TitledRoute } | { route: "spiel"; team1: Words; team2: Words } | Words;

function titleOf(title: PageTitle): string {
  if (typeof title === "string" || "record" in title) return textOf(title);
  if (title.route === "spiel") return ROUTES.spiel.title(title.team1, title.team2);
  return ROUTES[title.route].title;
}

const strip = tv({
  slots: {
    // From `lg` laid over the frame's strip, as tall and as sticky, with no ground of its own: the rail's toggle first,
    // at the head of the page's `main`, which a screen reader moving between landmarks reaches, and the title 16 px
    // past the toggle's box, which a finger's 40-px box moves on by its own width (`RailToggle`). Its hairline's width
    // stays in the box, unpainted, so the title is centred as the strip's other parts are. Below `lg`, where a long
    // title wraps, every part after the title stands centred on the title's first line rather than on all its lines:
    // the parts stand at the head's top, each one line of the head tall (`chips`), and the title's first line stands
    // centred on that line (`first`). One line of the head is the title's own, or a control's where the head holds one,
    // which is never shorter (`controls`); on a season page under a finger, the control's whether it holds one or not.
    // The record's link alone takes a row of its own there, under the title, so the title keeps its chip beside it (`link`).
    head: "flex min-w-0 shrink-0 items-start gap-4 px-4 pt-4 [view-transition-name:title] max-lg:flex-wrap max-lg:gap-y-0 lg:sticky lg:top-0 lg:z-10 lg:h-(--rail-strip) lg:items-center lg:border-b lg:border-transparent lg:ps-8 lg:pe-8 lg:pt-0",
    // A long name wraps on a phone, where the title heads the content, and is cut short only in the desktop strip. On a
    // phone it grows from nothing to its own width, so the head's wrap never moves the chips off the title's line.
    heading: "min-w-0 font-heading tracking-display break-words uppercase max-lg:max-w-max max-lg:flex-1 lg:truncate",
    // The title, its first line lowered to the centre of the head's line where a control sets that line.
    first: "",
    // The record's chips, centred in one line of the head.
    chips: "flex h-lh shrink-0 items-center gap-2",
    // At the strip's end on desktop; on a phone on the head's last row, its words in line with the title's, the
    // negative inset taking back the link's own.
    link: "ms-auto flex shrink-0 max-lg:order-last max-lg:-ms-3 max-lg:basis-full",
  },
  variants: {
    // The chips' box takes the title's size too, so its `1lh` is the title's line; each chip sets its own words' size.
    // Under a finger every season page's head takes the 40-px line the Spielplan's magnifier sets, so the content starts
    // at one height across the pages the bar moves between: the head as tall as its top inset and that line, and the
    // title's first line 4 px lower, centred on it, as a public page's 32-px line beside 40.
    scope: {
      saison: {
        head: "max-lg:pointer-coarse:min-h-14",
        heading: "text-2xl",
        first: "max-lg:pointer-coarse:pt-1",
        chips: "text-2xl max-lg:pointer-coarse:h-10",
      },
      area: { heading: "text-xl", chips: "text-xl" },
    },
    // A head holding a control after the title, the way on or the strip's link, never shorter than the title's line:
    // one line of the head is the control's.
    controls: {
      true: { chips: "h-8 pointer-coarse:h-10" },
    },
  },
  compoundVariants: [
    // The title's first line stands half of what the control is taller than it lower: 2 px for a signed-in page's 28-px
    // line beside 32 px, and 6 beside 40.
    { scope: "area", controls: true, class: { first: "max-lg:pt-0.5 max-lg:pointer-coarse:pt-1.5" } },
  ],
});

/** The column an editor and a read page set their blocks in, inside a rail page's content. */
export const formColumn = tv({ base: "mx-auto grid w-full max-w-form gap-6" });

/**
 * A rail page's title and content. On desktop the title stands after the rail's toggle in the 48-px strip the frame
 * draws, which runs the full width beside the rail with its hairline continuing the rail head's edge, on a public
 * season page with „Impressum“ and „Datenschutz“ at its end; on a phone the title heads the content under the band.
 * The page's templates place it, inside the `main` its column draws (`RailColumn`).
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
  /**
   * What that status leaves unsaid, after it. Neither chip gives way on a phone, nor moves to a row of its own as the
   * link does: the title takes what they leave and wraps.
   */
  flag?: ChipProps;
  /**
   * The page's one icon-only way on beside its title, after its chip, such as the Spielplan's magnifier to
   * the Spielsuche: the kit's link, which its tooltip names. It may read the page's address, as the
   * magnifier names its season, which the page arrives with.
   */
  action?: ReactElement;
  /**
   * A way to the record's public page, such as a match editor's to the match's own page, in words at the strip's end
   * as the strip's legal links stand, on a phone under the title, underlined as a link in running text is; absent
   * until the record has one.
   */
  link?: { href: Route; label: Copy };
  /** The editor's bar, at the foot of the content from the rail's separator to the edge. */
  bar?: ReactElement;
  children: ReactNode;
}) {
  const { head, heading, first, chips, link: linkSlot } = strip({ scope, controls: action !== undefined || link !== undefined });
  return (
    <>
      {/* Beside the page's fade, never in it, as the bar under it is: the fade writes a name of its own over the name of
          whatever stands at its top, so each stands apart, one picture across a page's change
          (`tokens.css`). Inside `main`, as the classic page's head is, so it is no banner beside the band. */}
      <header className={head()}>
        <RailToggle />
        <h1 className={heading({ class: first() })}>{titleOf(title)}</h1>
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
        {/* The legal pages, which no link standing on every page prefetches (`LEGAL_PAGES`). */}
        {scope === "saison" && (
          <nav
            aria-label={COPY.template.legal}
            className="ms-auto hidden gap-1 lg:flex">
            {LEGAL_PAGES.map((page) => (
              <NavigationLink
                key={page}
                href={ROUTES[page].path()}
                prefetch={false}
                data-kit-focus="ring"
                className={frameLink({ tone: "strip" })}>
                {ROUTES[page].title}
              </NavigationLink>
            ))}
          </nav>
        )}
      </header>
      <PageFade>
        {/* The content in one column, centred beside the rail on a wide screen, the gutter outside it; the editor's
            bar spans the whole width under it. */}
        <div className="flex w-full min-w-0 flex-1 flex-col px-4 pt-4 pb-8 overflow-anchor-none lg:px-8 lg:pt-8 lg:pb-12">
          <PageContent>
            <div className="mx-auto flex w-full max-w-content min-w-0 flex-1 flex-col gap-6">{children}</div>
          </PageContent>
        </div>
      </PageFade>
      {/* Marked, so the column leaves out the bottom bar whose place the page's own bar takes (`RailColumn`). */}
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

"use client";

import { createContext, use, useContext, useEffect, useState } from "react";
import { useParams, usePathname, useSelectedLayoutSegments } from "next/navigation";

import { Button as AriaButton } from "react-aria-components/Button";

import { COPY } from "@/core/copy/shared";
import { LEGAL_PAGES, ROLE_ROOTS, ROUTES } from "@/core/routes";
import { leaveDocumentFor } from "@/shared/utils/documentNavigation";
import { signOut } from "@/shared/utils/signOut";

import { ConfirmDialog } from "./ConfirmDialog";
import { CutText } from "./CutText";
import { hoverLook } from "./hoverStyles";
import { Icon } from "./Icon";
import { initials } from "./initials";
import { useAsked, useAskToLeave } from "./LeaveGuard";
import { menuEntry } from "./Link";
import { Menu } from "./Menu";
import { entryMark } from "./menuStyles";
import { currentOf, declaredPlaceOf, placeOf } from "./navPlace";
import { useRailCollapsed } from "./railContext";
import { RailTooltip } from "./RailState";
import { groupHeading, railFade, railGlyph } from "./railStyles";
import { FreshPerPage, Sheet } from "./Sheet";
import { ThemeChoice, ThemeRow } from "./ThemeChoice";
import { appToast } from "./Toast";
import { tv } from "./tv";
import { NavigationLink, useLeftArea, usePressed } from "./WholePage";

import type { Copy, RecordText } from "@/core/copy";
import type { Route } from "next";
import type { ReactElement, ReactNode } from "react";
import type { IconName } from "./Icon";
import type { MenuEntry, MenuLink } from "./Menu";

/** A page every season holds once, by its route in the table: a route whose address takes the season alone. */
type SaisonPage = {
  [K in keyof typeof ROUTES]: Parameters<(typeof ROUTES)[K]["path"]> extends [string] ? K : never;
}[keyof typeof ROUTES];

/**
 * A page a team holds once in each of its seasons, by its route in the table: a route whose address takes the team
 * and then the season, and is the team's Übersicht or lies under it. The address is part of the test: a season's page
 * of one record, such as a club's public page, takes two segments as well, the season first.
 */
type TeamPage = {
  [K in keyof typeof ROUTES]: Parameters<(typeof ROUTES)[K]["path"]> extends [string, string]
    ? ReturnType<(typeof ROUTES)[K]["path"]> extends ReturnType<typeof ROUTES.teamOverview.path>
      ? K
      : never
    : never;
}[keyof typeof ROUTES];

/**
 * One page a frame's menu leads to: its name, its glyph in the rail and in the phone bar, and its address, or
 * the season's page it is, whose address the frame fills in with the season the page works in, or the page of a
 * team's season it is, whose address the frame fills in with that season and the team the address names.
 */
type RailEntry = { id: string; label: Copy; icon: IconName } & (
  | { href: Route; saison?: never; team?: never }
  | { saison: SaisonPage; href?: never; team?: never }
  | { team: TeamPage; href?: never; saison?: never }
);

/** Entries the rail sets together under one heading; the first group of an area may stand without one. */
export type RailGroup = { heading?: Copy; entries: ReadonlyArray<RailEntry> };

/** The seasons a person may switch between, the newest first, and the one a page whose address names none works in. */
export type Saisons = {
  /** Each season's id, and its span as `formatPeriod` writes it on the server, which the rail's button shows under the name. */
  entries: ReadonlyArray<{ id: string; span: string }>;
  standard: string;
};

/**
 * A frame's seasons, read for the frame and handed down unawaited, so the read runs beside the page's own; `null`
 * where the person has no season yet.
 */
type SaisonFrame = {
  saisons: Promise<Saisons | null>;
  /** The season's first page, where a switch from a page with no counterpart in the other season lands. */
  home: SaisonPage;
  /** Where a season's page is reached while there is no season at all. */
  withoutSaison?: Route;
  teams?: never;
};

/**
 * A team frame's seasons, handed down unawaited as a season frame's are: every team the person holds, by its id as the
 * address spells it, each with the seasons the person holds it in. The layout reads the person and the address alone
 * names the team, so the frame takes the seasons of the team the address names; at the address of a team the person
 * does not hold it has no season to offer, and lists the team's pages at the team and season the address spells.
 */
type TeamFrame = {
  teams: Promise<ReadonlyArray<Saisons & { team: string }>>;
  /** The team's first page in a season, where a switch from a page with no counterpart in the other season lands. */
  home: TeamPage;
  saisons?: never;
  withoutSaison?: never;
};

/** The seasons a frame's season button offers and its season pages take: the person's own, or those of each team they hold. */
export type FrameSaisons = SaisonFrame | TeamFrame;

type SaisonScopeValue = (SaisonFrame & { pages: readonly SaisonPage[] }) | (TeamFrame & { pages: readonly TeamPage[] });

/**
 * A frame's seasons, with the season the last address naming one named, which a page whose address names none works in;
 * none once the frame's root has been shown since.
 */
const SaisonContext = createContext<(SaisonScopeValue & { chosen: string | undefined }) | null>(null);

/**
 * Hands the frame's seasons and its season pages to its menus, which a layout's server code cannot reach, and holds the
 * last season an address named for as long as the frame's layout stays mounted, until the frame's root is shown: React
 * state alone, so a reload or a new sign-in starts at the standard season, and nothing is stored.
 */
export function SaisonScope({ value, children }: { value: SaisonScopeValue; children: ReactNode }) {
  const [chosen, setChosen] = useState<string>();
  return (
    <SaisonContext value={{ ...value, chosen }}>
      {/* Reads the address, which no prerender knows: it renders with the page, at the page's request. */}
      <SaisonMemory
        root={rootOf(value)}
        choose={setChosen}
      />
      {children}
    </SaisonContext>
  );
}

/**
 * Records the season the address names once the page showing it is committed, and forgets it at the frame's root, which
 * works in the standard season: kept, the next page naming no season would turn back to the season shown before the
 * root. The record is read only on a page whose address names none, so the render after it changes nothing a person sees.
 */
function SaisonMemory({ root, choose }: { root: Route | undefined; choose: (saison: string | undefined) => void }) {
  const { saison } = useParams();
  const path = usePathname();
  useEffect(() => {
    if (typeof saison === "string") choose(saison);
    else if (path === root) choose(undefined);
  }, [saison, path, root, choose]);
  return null;
}

type Params = ReturnType<typeof useParams>;

/** A season page's address in a season, the team the address names filled in where the page is a team's. */
type SaisonAddress = (saison: string) => Route;

/** The season a page works in, with the seasons to switch between and the frame's season pages by their addresses. */
type FrameSaison = {
  entries: Saisons["entries"];
  active: string;
  /** The team the address names, in a team's frame. */
  team?: string;
  home: SaisonAddress;
  pages: ReadonlyArray<SaisonAddress>;
};

/** The frame's root, the address naming no season where its first page stands in the standard season (`ROLE_ROOTS`). */
function rootOf(frame: SaisonScopeValue | null): Route | undefined {
  return frame === null || frame.teams !== undefined ? undefined : ROLE_ROOTS[frame.home];
}

/**
 * The season the page works in: the one its address names where the frame holds it; at the frame's root, which draws
 * the standard season's page, the standard; on another page whose address names none, the one the last address naming
 * one named where the frame holds it; else the frame's standard. In a team's frame among the seasons of the team the
 * address names; `null` where there is none.
 */
export function useFrameSaison(): FrameSaison | null {
  const frame = useContext(SaisonContext);
  const { saison, team } = useParams();
  const path = usePathname();
  if (frame === null) return null;
  // The season chosen before is sought only where the address names none and the page is no root: an address naming a
  // season the frame does not hold, as a not-found page's, falls to the standard, as it would on the first page the
  // frame shows, and so does a root, whose page is the standard season's.
  const sought = typeof saison === "string" ? saison : path === rootOf(frame) ? undefined : frame.chosen;
  const activeIn = (held: Saisons) => held.entries.find((entry) => entry.id === sought)?.id ?? held.standard;

  if (frame.teams !== undefined) {
    const held = use(frame.teams).find((each) => each.team === team);
    if (held === undefined) return null;
    return {
      entries: held.entries,
      active: activeIn(held),
      team: held.team,
      home: (to) => ROUTES[frame.home].path(held.team, to),
      pages: frame.pages.map((page) => (to) => ROUTES[page].path(held.team, to)),
    };
  }

  const saisons = use(frame.saisons);
  if (saisons === null) return null;
  return {
    entries: saisons.entries,
    active: activeIn(saisons),
    home: (to) => ROUTES[frame.home].path(to),
    pages: frame.pages.map((page) => (to) => ROUTES[page].path(to)),
  };
}

/**
 * The same page in season `to`: the path with its season swapped, so a team's page stays its team's, and the
 * Spielsuche the Spielsuche, a filter dropped with the query, since it names one season's choices, as Teams' groups. A record's
 * page, an address naming a record past the season, has no counterpart there and lands on the list it lies under,
 * the season page the rail marks for it; a page whose address names no season lands on the season's first page.
 */
export function counterpart({
  path,
  params,
  to,
  home,
  pages,
}: {
  path: string;
  params: Params;
  to: string;
  home: SaisonAddress;
  pages: ReadonlyArray<SaisonAddress>;
}): Route {
  const from = params.saison;
  const segments = path.split("/");
  const at = typeof from === "string" ? segments.indexOf(from) : -1;
  if (typeof from !== "string" || at === -1) return home(to);

  // The root's `@modal` slot catches every address none of its pop-ups intercepts, so its `catchAll` holds the whole
  // path, a page's own name among it, and names no record: counted, it sent the Spielsuche to the season's first page.
  const records = Object.entries(params).flatMap(([name, value]) =>
    name === "saison" || name === "catchAll" || value === undefined ? [] : [value].flat(),
  );
  if (segments.slice(at + 1).some((segment) => records.includes(segment))) {
    const lists = pages.map((page) => ({ page, href: page(from) }));
    const list = lists.find(
      (each) =>
        each.href ===
        currentOf(
          path,
          lists.map((one) => one.href),
        ),
    );
    return (list?.page ?? home)(to);
  }

  segments[at] = to;
  return segments.join("/");
}

/**
 * The entries with their addresses, a season's page in the season the page works in and a team's with the team the
 * address names; one with no address is left out. With no season at all a season's page leads to `withoutSaison`,
 * which is its own address (`own`) only where no other entry leads there: a frame of one season page has its place
 * there, and several led to one address are the place of none. A team the person does not hold keeps its pages in the
 * menu, each at the team and season the address spells and each answering with the same refusal, so the menu there is
 * the one every team's address shows.
 */
function useEntries(groups: ReadonlyArray<RailGroup>) {
  const frame = useContext(SaisonContext);
  const saison = useFrameSaison();
  const { team, saison: named } = useParams();
  const hrefOf = (entry: RailEntry): Route | undefined => {
    if (entry.href !== undefined) return entry.href;
    if (entry.team !== undefined) {
      if (saison?.team !== undefined) return ROUTES[entry.team].path(saison.team, saison.active);
      const spelled = frame?.teams !== undefined && typeof team === "string" && typeof named === "string";
      return spelled ? ROUTES[entry.team].path(team, named) : undefined;
    }
    return saison === null ? frame?.withoutSaison : ROUTES[entry.saison].path(saison.active);
  };
  const led = groups.flatMap((group) => group.entries.map(hrefOf));
  return groups
    .map((group) => ({
      heading: group.heading,
      entries: group.entries.flatMap((entry) => {
        const href = hrefOf(entry);
        if (href === undefined) return [];
        const own = entry.saison === undefined || saison !== null || led.filter((each) => each === href).length === 1;
        const home = entry.saison !== undefined && entry.saison === frame?.home;
        return [{ id: entry.id, label: entry.label, icon: entry.icon, href, own, home }];
      }),
    }))
    .filter((group) => group.entries.length > 0);
}

/** The person signed in, as the rail's foot and the phone bar's account place show them. */
export type Account = {
  /** The person's name; an administrator's grant stores none, so the row names the address instead. */
  name?: RecordText;
  /**
   * The role the area is for, the row's second line on a page whose place gives none of its own. An area that is no
   * one role's gives none, and the row there is the name alone.
   */
  role?: Copy;
  /** The sign-in address: whole at the top of the menu, under the name where there is one; the row's own name where not. */
  address: RecordText;
  /**
   * Every Funktion the person holds, by the page each opens on; two or more open „Funktion wechseln“, one being no
   * choice to offer. The menu marks the one the page lies under, so a reader of the person marks none. A place of
   * several parts, as a team held in two seasons, lies under each part's address instead, and each part's `line` is
   * the row's second line on every page under it, as the team's short code and the seats held in that season: the
   * area's line cannot name the team, which the address alone knows.
   */
  roles?: ReadonlyArray<Omit<MenuLink, "isCurrent"> & { parts?: ReadonlyArray<{ href: Route; line: Copy }> }>;
};

/**
 * The place of the person's the page at `path` lies under, and the part of it, read from the address: a team's layout
 * stands above the team and the season of its address, so it names neither.
 */
function placeAt(account: Account, path: string) {
  const parts = (account.roles ?? []).flatMap((place) => {
    const own: ReadonlyArray<{ href: Route; line?: Copy }> = place.parts ?? [{ href: place.href }];
    return own.map((part) => ({ place, ...part }));
  });
  const href = currentOf(
    path,
    parts.map((part) => part.href),
  );
  return parts.find((part) => part.href === href);
}

/**
 * Ends the session and leaves the document whole, as Next's guide advises for a sign-out: a soft navigation
 * would keep every hidden route with its rows and typed text. A failure leaves the person where they are.
 */
async function signOutAndLeave() {
  if (await signOut().catch(() => false)) {
    leaveDocumentFor("/");
    return;
  }
  appToast("danger", COPY.shared.failure.unexpected);
}

/**
 * The account menu, the same in every area: „Funktion wechseln“ in a group of its own for a person holding two or
 * more Funktionen, its submenu marking the one the page lies under; Konto and Abmelden; Impressum and Datenschutz; and at
 * its foot the theme as one row, „Darstellung“ with the three glyphs. It heads with the person's whole address, under
 * their name where one is stored, for every role alike: the row is one line, which cuts a long address, so the menu is
 * where it is read in full. `accountPage` is the Konto page the menu opens: the phone's list of its pages, or on desktop
 * its first page, beside the rail listing the rest.
 */
function AccountMenu({
  account,
  accountPage,
  trigger,
  beside,
}: {
  account: Account;
  accountPage: Route;
  trigger: ReactElement;
  beside?: boolean;
}) {
  const here = placeAt(account, usePathname());
  const ask = useAskToLeave();
  const roles = (account.roles ?? []).map((place) => ({ ...place, isCurrent: place.href === here?.place.href }));
  const switchRole: ReadonlyArray<ReadonlyArray<MenuEntry>> =
    roles.length < 2 ? [] : [[{ kind: "submenu", label: COPY.shared.switchRole, links: roles }]];
  // Over unsaved changes the frame's question comes first, while the session still stands: a person who stays keeps
  // changes a save can still send. Discarding drops them before the session ends, so the document leaves holding
  // nothing and the browser asks no second time.
  const signOutAsked = () => (ask === null ? void signOutAndLeave() : ask(() => void signOutAndLeave()));
  return (
    <Menu
      label={COPY.template.account}
      placement="above"
      beside={beside}
      head={{ name: account.name, detail: account.address }}
      groups={[
        ...switchRole,
        [
          { kind: "link", label: COPY.template.account, href: accountPage },
          { kind: "action", label: COPY.shared.verb.signOut, onAction: signOutAsked },
        ],
        LEGAL_PAGES.map((page) => ({ kind: "link", label: ROUTES[page].title, href: ROUTES[page].path() })),
      ]}
      foot={{ label: COPY.template.theme.label, control: <ThemeChoice /> }}
      trigger={trigger}
    />
  );
}

/**
 * The entry the address belongs to: only by an address of its own, since a page several entries lead to is the place of
 * none of them; at the frame's root, the first page's, which the root draws, its entry leading to the season's address.
 */
function useCurrent<Entry extends { href: Route; own: boolean; home: boolean }>(entries: ReadonlyArray<Entry>) {
  const { saison } = useParams();
  const path = usePathname();
  const root = rootOf(useContext(SaisonContext));
  const own = entries.filter((entry) => entry.own);
  if (path === root) return own.find((entry) => entry.home);
  const href = placeOf(
    path,
    typeof saison === "string" ? saison : undefined,
    own.map((entry) => entry.href),
  );
  return own.find((entry) => entry.href === href);
}

/**
 * The entry a list marks current: from the press of an entry of its own, the one the navigation goes to, so the mark
 * moves at once; else the one the address belongs to (`useCurrent`).
 */
function useMarked<Entry extends { href: Route; own: boolean; home: boolean }>(entries: ReadonlyArray<Entry>) {
  const current = useCurrent(entries);
  const own = entries.filter((entry) => entry.own);
  const pressed = usePressed(own.map((entry) => entry.href));
  return pressed === undefined ? current : own.find((entry) => entry.href === pressed);
}

// The current entry carries the rail's own mark of the page it is on (`entryMark`'s `place`), drawn from its
// `aria-current`, its muted words and their hover giving way to it; a menu's chosen entry is marked otherwise, by its
// check. Collapsed, the entry clips its words past its glyph's box (`railGlyph`).
const railEntry = tv({
  base: `flex h-8 items-center gap-3 overflow-hidden rounded-lg px-3 text-sm font-medium whitespace-nowrap text-fg-muted transition-colors duration-(--motion-state) pointer-coarse:h-10 ${hoverLook({ host: "link", answer: "full" })} ${entryMark({ mark: "place" })}`,
});

// A group's heading fades as the rail collapses and its 24-px line folds away, so the entries below slide
// up with the width rather than jump, as shadcn/ui's sidebar folds its group labels.
const railHeading = groupHeading({
  class:
    "mb-1 overflow-hidden px-3 py-1 whitespace-nowrap transition-[margin,opacity] duration-(--motion-in) group-data-collapsed:-mt-6 group-data-collapsed:mb-0 group-data-collapsed:opacity-0",
});

// Where a heading folds away, a hairline as wide as a glyph fades in, centred in the 16-px gap above its
// group, so the collapsed rail still reads in groups, as Linear's and Vercel's collapsed
// sidebars do; none above the first group, which nothing precedes.
const railRule = tv({
  base: "pointer-events-none absolute inset-x-0 -top-2 mx-auto h-px w-4.5 bg-border opacity-0 transition-opacity duration-(--motion-in) group-data-collapsed:opacity-100",
});

/**
 * The rail's entries in their groups, led by the seasons' read:
 * for a season the frame does not hold, to its standard, since the not-found page stands in the frame, and a menu
 * following an unknown season would lead every entry to another not-found page.
 */
export function RailEntries({ groups: given }: { groups: ReadonlyArray<RailGroup> }) {
  const groups = useEntries(given);
  const current = useMarked(groups.flatMap((group) => group.entries));
  return (
    // One column no wider than the rail: an implicit column grows to its group's unbreakable content, and a
    // heading or an entry's words, each kept on one line, outgrow the collapsed rail, which would carry every
    // entry's fill to the rail's edge and past it.
    <nav
      aria-label={COPY.template.navigation}
      className="grid min-h-0 flex-1 grid-cols-1 content-start gap-4 overflow-y-auto px-3 py-2">
      {groups.map((group, index) => (
        <div
          key={group.heading ?? index}
          className="relative">
          {group.heading !== undefined && index > 0 && (
            <span
              aria-hidden
              className={railRule()}
            />
          )}
          {group.heading !== undefined && <h2 className={railHeading}>{group.heading}</h2>}
          <div className="grid gap-1">
            {group.entries.map((entry) => (
              <RailTooltip
                key={entry.id}
                label={entry.label}>
                <NavigationLink
                  href={entry.href}
                  aria-current={entry === current ? "page" : undefined}
                  data-kit-focus="inset"
                  className={railEntry()}>
                  <span className={railGlyph()}>
                    <Icon
                      glyph={entry.icon}
                      size={18}
                    />
                  </span>
                  <span className={railFade()}>{entry.label}</span>
                </NavigationLink>
              </RailTooltip>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

const avatar = tv({
  base: "flex shrink-0 items-center justify-center rounded-full bg-bg-muted font-semibold text-fg",
  variants: {
    size: {
      rail: "size-8 text-xs",
      bar: "size-6 text-xs",
    },
  },
});

/**
 * The person signed in, read for the frame and handed down unawaited, so the read runs beside the page's own;
 * `null` for a session the area turns away, whose page sends it on.
 */
export type AccountRead = Promise<Account | null>;

/**
 * The rail's foot when signed in: the avatar, the name and the role under it, the role of the place the page lies
 * under where that place gives its own, else the area's, and the name alone where neither gives one. The whole row is
 * the one button opening the account menu, filled under the pointer as the season button over it is, so it carries no
 * „…“ of its own, which would read as a second, smaller target, and the name keeps that room. Collapsed, the avatar
 * alone stands centred and the words fade, clipped by the row; the menu then opens beside the row, at the rail's edge.
 */
export function AccountRow({ account: read }: { account: AccountRead }) {
  const collapsed = useRailCollapsed();
  const path = usePathname();
  const account = use(read);
  if (account === null) return null;
  const { record: name } = account.name ?? account.address;
  const role = placeAt(account, path)?.line ?? account.role;
  return (
    <AccountMenu
      account={account}
      accountPage={ROUTES.accountSignIn.path()}
      beside={collapsed}
      trigger={
        <AriaButton
          data-kit-focus="ring"
          className={`flex min-h-12 w-full items-center gap-3 overflow-hidden rounded-lg px-2 py-1 text-start text-sm ${hoverLook({ host: "aria" })}`}>
          <span
            aria-hidden
            className={avatar({ size: "rail" })}>
            {initials(name)}
          </span>
          <span className={railFade({ class: "grid min-w-0 flex-1" })}>
            {/* One line, an address standing as the name too, cut with „…“ and whole on hover, so the foot stands as
                tall as the editor's bar beside it (`editorBarLook`); Konto shows the whole address. */}
            <CutText
              text={name}
              className="truncate font-semibold text-fg"
            />
            {role !== undefined && <span className="truncate text-xs text-fg-muted">{role}</span>}
          </span>
        </AriaButton>
      }
    />
  );
}

// The current place takes the rail's mark, the muted fill with its words in green, so it differs from the others by more
// than hue; it keeps its green under the pointer, and every other place turns its words full colour. Drawn from the
// variant rather than `aria-current`, which „Mehr“, a button, never carries.
const barPlace = tv({
  base: "flex h-full min-w-0 flex-col items-center justify-center gap-1 text-xs font-medium transition-colors duration-(--motion-state)",
  variants: {
    current: {
      true: "bg-bg-muted text-brand",
      false: "text-fg-muted",
    },
    host: {
      link: hoverLook({ host: "link" }),
      aria: hoverLook({ host: "aria" }),
    },
  },
  compoundVariants: [
    { host: "link", current: false, class: hoverLook({ host: "link", answer: "words" }) },
    { host: "aria", current: false, class: hoverLook({ host: "aria", answer: "words" }) },
  ],
});

/** The frame's menu as the phone's band and bar draw it, which a nested layout placing them cannot be handed. */
type FrameMenu = {
  groups: ReadonlyArray<RailGroup>;
  bar: ReadonlyArray<string>;
  /**
   * Links the rail keeps in its foot or the strip, which the phone reaches through „Mehr“.
   */
  extra: ReadonlyArray<{ label: Copy; href: Route }>;
  account?: AccountRead;
};

const MenuContext = createContext<FrameMenu | null>(null);

/** Hands the frame's menu to the band and the bar, wherever in the frame's layouts they are placed. */
export function MenuScope({ value, children }: { value: FrameMenu; children: ReactNode }) {
  return <MenuContext value={value}>{children}</MenuContext>;
}

/**
 * The phone's bottom bar: its pages, „Mehr“ where the menu holds more, and the account as a place of its
 * own. „Mehr“ opens the rest of the menu as a sheet, grouped as the rail is, with the frame's extra links and, where
 * nobody is signed in, the theme at its foot.
 */
export function BarPlaces() {
  const menu = useContext(MenuContext);
  return menu === null ? null : <Places {...menu} />;
}

function Places({ groups: given, bar, extra, account }: FrameMenu) {
  const groups = useEntries(given);
  const entries = groups.flatMap((group) => group.entries);
  const current = useMarked(entries);
  const placed = bar.flatMap((id) => entries.filter((entry) => entry.id === id));
  const rest = groups
    .map((group) => ({ ...group, entries: group.entries.filter((entry) => !bar.includes(entry.id)) }))
    .filter((group) => group.entries.length > 0);
  // „Mehr“ is lit as the place of a page its sheet leads to, as a bar place is of its own, so the bar always marks one.
  const inSheet = rest.some((group) => group.entries.some((entry) => entry === current));
  const more = rest.length > 0 || extra.length > 0;
  // Counted from what the bar holds rather than from the places parsed so far, which a browser painting the document
  // as it arrives would lay out wider, one track at a time; the account's track stands empty where its read answers nobody.
  const tracks = placed.length + (more ? 1 : 0) + (account === undefined ? 0 : 1);

  return (
    // At the column's foot, by its margin, whether a page stands above it or none does yet.
    <nav
      aria-label={COPY.template.navigation}
      style={{ gridTemplateColumns: `repeat(${String(tracks)}, minmax(0, 1fr))` }}
      className="sticky bottom-0 z-20 mt-auto grid h-(--rail-bar) border-t border-border bg-bg [view-transition-name:bar] lg:hidden">
      {placed.map((entry) => (
        <NavigationLink
          key={entry.id}
          href={entry.href}
          aria-current={entry === current ? "page" : undefined}
          data-kit-focus="inset"
          className={barPlace({ current: entry === current, host: "link" })}>
          <Icon
            glyph={entry.icon}
            size={18}
          />
          {/* No inset of its own: five places share a 360-px bar, and „K.-o.-Runde“ needs its column's whole width;
              the words stand centred, so the room their columns leave them parts two labels. */}
          <span className="max-w-full truncate">{entry.label}</span>
        </NavigationLink>
      ))}
      {more && (
        <FreshPerPage>
          <Sheet
            label={COPY.template.more}
            trigger={
              <AriaButton
                data-kit-focus="inset"
                className={barPlace({ current: inSheet, host: "aria" })}>
                <Icon
                  glyph="more"
                  size={18}
                />
                {COPY.template.more}
              </AriaButton>
            }>
            <div className="grid gap-4 pt-2">
              {rest.map((group, index) => (
                <div
                  key={group.heading ?? index}
                  className="grid gap-1">
                  {group.heading !== undefined && <h2 className={groupHeading({ class: "px-3 py-1" })}>{group.heading}</h2>}
                  {group.entries.map((entry) => (
                    <NavigationLink
                      key={entry.id}
                      href={entry.href}
                      aria-current={entry === current ? "page" : undefined}
                      data-kit-focus="inset"
                      className={menuEntry({ size: "phone" })}>
                      <Icon
                        glyph={entry.icon}
                        size={18}
                      />
                      {entry.label}
                    </NavigationLink>
                  ))}
                </div>
              ))}
              {extra.length > 0 && (
                <div className="grid gap-1 border-t border-border pt-2">
                  {extra.map((link) => (
                    <NavigationLink
                      key={link.href}
                      href={link.href}
                      data-kit-focus="inset"
                      className={menuEntry({ size: "phone" })}>
                      {link.label}
                    </NavigationLink>
                  ))}
                </div>
              )}
              {/* Signed out, no account menu stands in the bar, so its foot's theme stands at the sheet's foot. */}
              {account === undefined && <ThemeRow place="sheet" />}
            </div>
          </Sheet>
        </FreshPerPage>
      )}
      {account !== undefined && <AccountPlace account={account} />}
    </nav>
  );
}

function AccountPlace({ account: read }: { account: AccountRead }) {
  const account = use(read);
  if (account === null) return null;
  return (
    <AccountMenu
      account={account}
      accountPage={ROUTES.account.path()}
      trigger={
        <AriaButton
          data-kit-focus="inset"
          className={barPlace({ current: false, host: "aria" })}>
          <span
            aria-hidden
            className={avatar({ size: "bar" })}>
            {initials((account.name ?? account.address).record)}
          </span>
          {COPY.template.account}
        </AriaButton>
      }
    />
  );
}

// On the dark-green band, as tall as a touch target; the chevron stands where the logo's edge would.
// The way back reads a step bolder than the band's links, being the band's one act there, and answers the pointer as they do.
// In the collapsed rail it takes an entry's place, as `railEntry` and `railGlyph` set one: its box reaches the rail's
// 12-px inset on both sides, the chevron's 24-px box after 12 px centring it in the 72-px rail, the words fade as
// `railFade` fades an entry's, clipped by the box, and the pointer lays the hover layer, the words' underline being
// gone. Each from `lg:`, where the rail stands, rather than by `railFade` and `railGlyph` themselves: the phone's band
// stands under the same root, which keeps the collapsed mark when a window folded on desktop narrows.
const back = tv({
  slots: {
    root: `-ms-2 flex h-10 min-w-0 items-center gap-1 overflow-hidden rounded-lg ps-1 pe-3 text-sm font-semibold whitespace-nowrap text-on-brand lg:group-data-collapsed:-ms-3 lg:group-data-collapsed:-me-3 lg:group-data-collapsed:ps-3 lg:group-data-collapsed:hover:bg-layer lg:group-data-collapsed:active:bg-layer ${hoverLook({ host: "link", answer: "underline" })}`,
    glyph: "flex shrink-0 justify-center lg:group-data-collapsed:w-6",
    words: "transition-opacity duration-(--motion-in) lg:group-data-collapsed:opacity-0",
  },
});

/**
 * „‹ Zurück“ in the band where the logo stands: in Konto, and on a phone in an editor, whose unsaved changes it asks
 * about first, as every link out of the editor does (`NavigationLink`). In the collapsed rail the chevron stands alone
 * and the tooltip names it, as it names an entry.
 */
export function BackControl({ href }: { href: Route }) {
  const { root, glyph, words } = back();
  return (
    <RailTooltip label={COPY.shared.back}>
      <NavigationLink
        href={href}
        data-kit-focus="ring"
        className={root()}>
        <span className={glyph()}>
          <Icon
            glyph="back"
            size={18}
          />
        </span>
        <span className={words()}>{COPY.shared.back}</span>
      </NavigationLink>
    </RailTooltip>
  );
}

/**
 * The one question every way out of an editor holding unsaved changes asks, drawn once by the frame: discarding drops
 * the changes and takes the way out, „Zurück“ stays on the page with them.
 */
export function LeaveQuestion() {
  const asked = useAsked();
  const open = {
    isOpen: asked?.isOpen ?? false,
    onOpenChange: (isOpen: boolean) => {
      if (!isOpen) asked?.close();
    },
  };
  const onConfirm = () => {
    asked?.guard.discard();
    asked?.leave();
  };
  // Mounted closed from the first render, as a held question is, with its words from the first way out that asks.
  return (
    <ConfirmDialog
      question={
        asked === null
          ? null
          : { verb: "discard", subject: COPY.template.changes, consequence: COPY.template.changesLost(asked.guard.count), tone: "danger" }
      }
      open={open}
      onConfirm={onConfirm}
    />
  );
}

/**
 * Konto's own way back once the read naming it has landed: „‹ Zurück“ to the page of an area Konto was opened from,
 * where a navigation since the document loaded left one, else to the address the read answers; or `none`, the logo,
 * where the read answers no address, the person having nowhere to go back to.
 */
export function ReadBack({ back, none }: { back: Promise<Route | null>; none: ReactNode }) {
  const href = use(back);
  const left = useLeftArea();
  return href === null ? none : <BackControl href={left ?? href} />;
}

/**
 * What stands at the start of the phone's band: „‹ Zurück“ to the page the address's route belongs to, else `start`,
 * the frame's own. That page is the one the route declares (`declaredPlaceOf`), as a line-up declares its match
 * editor, which no menu lists, and Konto's pages their list; else, for an editor, the list the rail marks for it, a
 * record's page lying under its list. An editor is a page in an `(editor)` folder under the frame's layout, a route
 * group Next's segments name. Read from the address and those segments, which the server renders the page with, so the
 * band stands right before the page hydrates.
 */
export function BandStart({ start }: { start: ReactNode }) {
  const groups = useEntries(useContext(MenuContext)?.groups ?? []);
  const current = useCurrent(groups.flatMap((group) => group.entries));
  const { saison } = useParams();
  const path = usePathname();
  const isEditor = useSelectedLayoutSegments().includes("(editor)");
  const declared = declaredPlaceOf(path, typeof saison === "string" ? saison : undefined);
  const href = declared ?? (isEditor ? current?.href : undefined);
  return href === undefined ? start : <BackControl href={href} />;
}

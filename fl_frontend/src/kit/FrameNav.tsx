"use client";

import { createContext, use, useContext, useEffect, useState, useSyncExternalStore } from "react";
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
import type { Dispatch, ReactElement, ReactNode, SetStateAction } from "react";
import type { IconName } from "./Icon";
import type { MenuEntry, MenuLink } from "./Menu";

/** A page every season holds once, by its route in the table: a route whose address takes the season alone. */
type SaisonPage = {
  [K in keyof typeof ROUTES]: Parameters<(typeof ROUTES)[K]["path"]> extends [string] ? K : never;
}[keyof typeof ROUTES];

/**
 * A page a team holds once in each of its seasons: a route taking the team then the season and lying under the team's
 * Übersicht, since a season's page of one record, such as a club's public page, takes two segments as well.
 */
type TeamPage = {
  [K in keyof typeof ROUTES]: Parameters<(typeof ROUTES)[K]["path"]> extends [string, string]
    ? ReturnType<(typeof ROUTES)[K]["path"]> extends ReturnType<typeof ROUTES.teamOverview.path>
      ? K
      : never
    : never;
}[keyof typeof ROUTES];

/** One page a frame's menu leads to, by its address or by the season's or team's page whose address the frame fills in. */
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
 * A team frame's seasons, handed down unawaited: every team the person holds, by its id as the address spells it, since
 * the layout reads the person and the address alone names the team.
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

/** The season each history entry showed, by the entry's key, so Back and Forward show a page in the season it had. */
type Seen = ReadonlyMap<string, string | undefined>;

type Scope = SaisonScopeValue & { chosen: string | undefined; seen: Seen };

const SaisonContext = createContext<Scope | null>(null);

/**
 * Hands the frame's seasons to its menus and holds the season last shown, and the one each history entry showed, in
 * React state alone, so a reload or a new sign-in starts at the standard season.
 */
export function SaisonScope({ value, children }: { value: SaisonScopeValue; children: ReactNode }) {
  const [chosen, setChosen] = useState<string>();
  const [seen, setSeen] = useState<Seen>(new Map());
  const scope = { ...value, chosen, seen };
  return (
    <SaisonContext value={scope}>
      {/* Reads the address, which no prerender knows: it renders with the page, at the page's request. */}
      <SaisonMemory
        scope={scope}
        choose={setChosen}
        remember={setSeen}
      />
      {children}
    </SaisonContext>
  );
}

/**
 * Records the season the page shows, which the next page naming none continues in and Back to the page's history entry
 * shows again; none at the frame's root, which works in the standard season.
 */
function SaisonMemory({
  scope,
  choose,
  remember,
}: {
  scope: Scope;
  choose: (saison: string | undefined) => void;
  remember: Dispatch<SetStateAction<Seen>>;
}) {
  const { saison } = useParams();
  const path = usePathname();
  const key = useEntryKey(path);
  const shown = soughtIn(scope, saison, path, key);
  useEffect(() => {
    choose(shown);
    if (key !== undefined) remember((seen) => (seen.has(key) && seen.get(key) === shown ? seen : new Map(seen).set(key, shown)));
  }, [shown, key, choose, remember]);
  return null;
}

/** The Navigation API, which TypeScript declares on every window though Safari before 26.2 and Firefox before 147 lack it. */
const navigationApi = (): Navigation | undefined => ("navigation" in window ? window.navigation : undefined);

function onEntryChange(change: () => void) {
  const api = navigationApi();
  api?.addEventListener("currententrychange", change);
  return () => api?.removeEventListener("currententrychange", change);
}

/**
 * The key of the history entry the page on screen belongs to, none while the browser's entry and the rendered address
 * differ, as between a traversal's change of entry and Next's render of its page.
 */
function useEntryKey(path: string): string | undefined {
  const entry = useSyncExternalStore(
    onEntryChange,
    () => navigationApi()?.currentEntry ?? null,
    () => null,
  );
  if (entry === null || entry.url === null) return undefined;
  const at = new URL(entry.url);
  return new URL(path, at).pathname === at.pathname ? entry.key : undefined;
}

type Params = ReturnType<typeof useParams>;

/**
 * The season a page asks for: the one its address names, none at the frame's root, else the one its history entry
 * showed, else the one shown last.
 */
function soughtIn(scope: Scope, saison: Params[string], path: string, key: string | undefined) {
  if (typeof saison === "string") return saison;
  if (path === rootOf(scope)) return undefined;
  return key !== undefined && scope.seen.has(key) ? scope.seen.get(key) : scope.chosen;
}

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

/** The frame's root, the address naming no season where its first page stands in the standard season. */
function rootOf(frame: SaisonScopeValue | null): Route | undefined {
  return frame === null || frame.teams !== undefined ? undefined : ROLE_ROOTS[frame.home];
}

/**
 * The season the page works in, the one `soughtIn` answers where the frame holds it, else the standard; `null` where the
 * frame, or the team the address names, holds none.
 */
export function useFrameSaison(): FrameSaison | null {
  const frame = useContext(SaisonContext);
  const { saison, team } = useParams();
  const path = usePathname();
  const key = useEntryKey(path);
  if (frame === null) return null;
  // An address naming a season the frame does not hold, as a not-found page's, falls to the standard, since a menu
  // following it would lead every entry to another not-found page.
  const sought = soughtIn(frame, saison, path, key);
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
 * The same page in season `to`, its query dropped since a filter names one season's choices; a record's page lands on
 * the list it belongs to, and a page whose address names no season on the season's first page.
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

  // The root `@modal` slot's `catchAll` holds the whole path, a page's own name among it, so counted as a record it would
  // send the Spielsuche to the season's first page.
  const records = Object.entries(params).flatMap(([name, value]) =>
    name === "saison" || name === "catchAll" || value === undefined ? [] : [value].flat(),
  );
  if (segments.slice(at + 1).some((segment) => records.includes(segment))) {
    const lists = pages.map((page) => ({ page, href: page(from) }));
    const list = lists.find(
      (each) =>
        each.href ===
        placeOf(
          path,
          from,
          lists.map((one) => one.href),
        ),
    );
    return (list?.page ?? home)(to);
  }

  segments[at] = to;
  return segments.join("/");
}

/**
 * The entries with their addresses: without a season a season's page leads to `withoutSaison`, its place only where no
 * other entry leads there, and a team the person does not hold keeps its pages at the team and season the address spells.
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
   * The role the area is for, the second line of the row and of the menu's head where the page's place gives none; an
   * area of no one role gives none.
   */
  role?: Copy;
  /** The sign-in address: whole at the top of the menu, under the name where there is one; the row's own name where not. */
  address: RecordText;
  /**
   * Every Funktion the person holds, by the page each opens on; a place of several parts, as a team held in two seasons,
   * names each part's address and its `line`, since the area's line cannot name the team the address alone knows.
   */
  roles?: ReadonlyArray<Omit<MenuLink, "isCurrent"> & { parts?: ReadonlyArray<{ href: Route; line: Copy }> }>;
};

/** The place and part the page at `path` lies under, read from the address, since a team's layout names neither. */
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

/** Ends the session and leaves the document whole, since a soft navigation would keep every hidden route's rows and typed text. */
async function signOutAndLeave() {
  if (await signOut().catch(() => false)) {
    leaveDocumentFor("/");
    return;
  }
  appToast("danger", COPY.shared.failure.unexpected);
}

/** The sign-out as a row of Konto's list, whose frame draws a phone no bar and so no account menu. */
export function SignOutRow({ className, children }: { className: string; children: ReactNode }) {
  return (
    <AriaButton
      data-kit-focus="inset"
      className={className}
      onPress={() => void signOutAndLeave()}>
      {children}
    </AriaButton>
  );
}

/**
 * The account menu, the same in every area, headed by the Funktion the page is in, which the phone's bar names nowhere
 * else, and the whole address, since the row's one line cuts a long one.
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
  // Asked while the session still stands, so staying keeps changes a save can still send, and discarding leaves the
  // browser nothing to ask a second time.
  const signOutAsked = () => (ask === null ? void signOutAndLeave() : ask(() => void signOutAndLeave()));
  return (
    <Menu
      label={COPY.template.account}
      placement="above"
      beside={beside}
      head={{ name: account.name, line: here?.line ?? account.role, detail: account.address }}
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
 * The entry the address belongs to, by an address of its own alone, since a page several entries lead to is the place of
 * none of them; at the frame's root, the first page's, which the root draws.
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

/** The entry a list marks current: the one just pressed, so the mark moves at once, else the one the address belongs to. */
function useMarked<Entry extends { href: Route; own: boolean; home: boolean }>(entries: ReadonlyArray<Entry>) {
  const current = useCurrent(entries);
  const own = entries.filter((entry) => entry.own);
  const pressed = usePressed(own.map((entry) => entry.href));
  return pressed === undefined ? current : own.find((entry) => entry.href === pressed);
}

// Collapsed, the entry clips its words past its glyph's box.
const railEntry = tv({
  base: `flex h-8 items-center gap-3 overflow-hidden rounded-lg px-3 text-sm font-medium whitespace-nowrap text-fg-muted transition-colors duration-(--motion-state) pointer-coarse:h-10 ${hoverLook({ host: "link", answer: "full" })} ${entryMark({ mark: "place" })}`,
});

// The heading's 24-px line folds away as it fades, so the entries below slide up with the rail's width rather than jump.
const railHeading = groupHeading({
  class:
    "mb-1 overflow-hidden px-3 py-1 whitespace-nowrap transition-[margin,opacity] duration-(--motion-in) group-data-collapsed:-mt-6 group-data-collapsed:mb-0 group-data-collapsed:opacity-0",
});

// Fades in where a heading folds away, so the collapsed rail still reads in groups.
const railRule = tv({
  base: "pointer-events-none absolute inset-x-0 -top-2 mx-auto h-px w-4.5 bg-border opacity-0 transition-opacity duration-(--motion-in) group-data-collapsed:opacity-100",
});

export function RailEntries({ groups: given }: { groups: ReadonlyArray<RailGroup> }) {
  const groups = useEntries(given);
  const current = useMarked(groups.flatMap((group) => group.entries));
  return (
    // An explicit column, since an implicit one grows to its words' unbreakable width and carries every entry's fill past
    // the collapsed rail's edge.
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
 * The rail's foot when signed in, the whole row one button opening the account menu, so it carries no „…“ of its own,
 * which would read as a second, smaller target.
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
            {/* One line cut with „…“, so the foot stands as tall as the editor's bar beside it. */}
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

// Drawn from a variant rather than `aria-current`, which „Mehr“, a button, never carries; a fill beside the green makes
// the current place differ by more than hue.
const barPlace = tv({
  base: "flex h-full min-w-0 flex-col items-center justify-center gap-1 text-[min(var(--text-xs),13px)]/4 font-medium transition-colors duration-(--motion-state)",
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
  /** Links outside the rail's groups, which the phone reaches through „Mehr“. */
  extra: ReadonlyArray<{ label: Copy; href: Route }>;
  account?: AccountRead;
};

const MenuContext = createContext<FrameMenu | null>(null);

/** Hands the frame's menu to the band and the bar, wherever in the frame's layouts they are placed. */
export function MenuScope({ value, children }: { value: FrameMenu; children: ReactNode }) {
  return <MenuContext value={value}>{children}</MenuContext>;
}

/** The phone's bottom bar, „Mehr“ opening the rest of the menu as a sheet. */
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
          {/* No inset, since five places share a 360-px bar and „K.-o.-Runde“ needs its column's whole width, which is
              also why the bar's words stop growing with the browser's text size. */}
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
          {/* The box of the other places' icons, which the larger circle stands out of evenly, so „Konto“ shares the line
              of their labels. */}
          <span
            aria-hidden
            className="flex size-4.5 shrink-0 items-center justify-center">
            <span className={avatar({ size: "bar" })}>{initials((account.name ?? account.address).record)}</span>
          </span>
          {COPY.template.account}
        </AriaButton>
      }
    />
  );
}

// The collapsed looks hang off `lg:` rather than the rail's own recipes, since the phone's band stands under the same
// root, which keeps the collapsed mark when a window folded on desktop narrows.
const back = tv({
  slots: {
    root: `-ms-2 flex h-10 min-w-0 items-center gap-1 overflow-hidden rounded-lg ps-1 pe-3 text-sm font-semibold whitespace-nowrap text-on-brand lg:group-data-collapsed:-ms-3 lg:group-data-collapsed:-me-3 lg:group-data-collapsed:ps-3 lg:group-data-collapsed:hover:bg-layer lg:group-data-collapsed:active:bg-layer ${hoverLook({ host: "link", answer: "underline" })}`,
    glyph: "flex shrink-0 justify-center lg:group-data-collapsed:w-6",
    words: "transition-opacity duration-(--motion-in) lg:group-data-collapsed:opacity-0",
  },
});

/** „‹ Zurück“ in the band where the logo stands; in the collapsed rail the chevron stands alone and the tooltip names it. */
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

/** The one question every way out of an editor holding unsaved changes asks, drawn once by the frame. */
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
  // Mounted closed from the first render, and the asked state outlives the close, so its words stay while it fades.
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
 * Konto's way back: to the area's page Konto was opened from where a navigation left one, else to the address the read
 * answers, or `none` where it answers none.
 */
export function ReadBack({ back, none }: { back: Promise<Route | null>; none: ReactNode }) {
  const href = use(back);
  const left = useLeftArea();
  return href === null ? none : <BackControl href={left ?? href} />;
}

/**
 * The phone band's start: „‹ Zurück“ to the page the route declares, or an editor's list, else `start`, read from what
 * the server renders with, so the band stands right before the page hydrates.
 */
export function BandStart({ start }: { start: ReactNode }) {
  const groups = useEntries(useContext(MenuContext)?.groups ?? []);
  const current = useCurrent(groups.flatMap((group) => group.entries));
  const { saison } = useParams();
  const path = usePathname();
  const isEditor = useSelectedLayoutSegments().includes("(editor)");
  const declared = declaredPlaceOf(path, typeof saison === "string" ? saison : undefined);
  const href = declared?.back === true ? declared.href : isEditor ? current?.href : undefined;
  return href === undefined ? start : <BackControl href={href} />;
}

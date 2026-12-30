import { COPY } from "./copy/shared";

import type { Copy } from "./copy";
import type { MailedLinkRoute } from "./mailedLink";

/**
 * List it in the sitemap (`index`); fetch it unlisted (`noindex`, which the page says itself, so the engine must be let
 * in to read it); or never fetch it (`disallow`, which the robots file says by the address's first segment).
 */
type Crawl = "index" | "noindex" | "disallow";

/**
 * Next's typed routes are off, so the compiler holds no row to a page. A `null` title marks a page named by its record,
 * which hands that name as a title of its own, or an address that renders nothing.
 */
export type RouteEntry = {
  readonly path: (...segments: never) => `/${string}`;
  readonly title: Copy | ((...names: never) => Copy) | null;
  readonly crawl: Crawl;
  /**
   * The page this one belongs to, which the frame marks and leads back to: `entry` its row, taking this page's dynamic
   * segments in order, `pattern` this page's folder path, and `back: false` where it is marked alone.
   */
  readonly place?: { readonly entry: string; readonly pattern: `/${string}`; readonly back?: false };
};

export const segmentCount = (row: RouteEntry): number => row.path.length;

/** A row's address with each of its segments `filler`, for a reader walking every row rather than linking one. */
export function addressOf(row: RouteEntry, filler: string): `/${string}` {
  // A row's `path` takes `never`, so a link names its row; walking the rows, every segment takes the same string.
  const path = row.path as (...segments: string[]) => `/${string}`;
  return path(...Array.from({ length: path.length }, () => filler));
}

/**
 * Signed-in pages, sign-in pages and pages a mail opens are never indexed, and a signed-in page or one a mail opens,
 * whose link carries a token, is never fetched.
 */
export const ROUTES = {
  /** The landing, named by the line the footer carries; the title template adds the league's name. */
  home: { path: () => "/" as const, title: COPY.template.oberstufenliga, crawl: "index" },
  /**
   * The season the site is on, for a link that cannot know which: a route handler sending the request on to that
   * season's Übersicht.
   */
  saisons: { path: () => "/saisons" as const, title: null, crawl: "noindex" },
  // The same for each of the season's pages, a fixed segment taking the address before `[saison]`.
  saisonsSpielplan: { path: () => "/saisons/spielplan" as const, title: null, crawl: "noindex" },
  saisonsKORunde: { path: () => "/saisons/ko-runde" as const, title: null, crawl: "noindex" },
  saisonsTabelle: { path: () => "/saisons/tabelle" as const, title: null, crawl: "noindex" },
  saisonsTeams: { path: () => "/saisons/teams" as const, title: null, crawl: "noindex" },
  saisonsTorschuetzen: { path: () => "/saisons/torschuetzen" as const, title: null, crawl: "noindex" },
  saisonsSpielSearch: { path: () => "/saisons/search" as const, title: null, crawl: "noindex" },
  saison: {
    path: (saison: string) => `/saisons/${saison}` as const,
    title: COPY.shared.overview,
    crawl: "index",
  },
  spielplan: {
    path: (saison: string) => `/saisons/${saison}/spielplan` as const,
    title: COPY.page.spielplan,
    crawl: "index",
  },
  tabelle: {
    path: (saison: string) => `/saisons/${saison}/tabelle` as const,
    title: COPY.page.tabelle,
    crawl: "index",
  },
  teams: {
    path: (saison: string) => `/saisons/${saison}/teams` as const,
    title: COPY.page.teams,
    crawl: "index",
  },
  /** A club's page in one season, its squad among it, named by the club. */
  team: {
    path: (saison: string, team: string) => `/saisons/${saison}/teams/${team}` as const,
    title: null,
    crawl: "index",
  },
  spiel: {
    path: (saison: string, spiel: string) => `/saisons/${saison}/spiele/${spiel}` as const,
    title: COPY.page.spiel,
    crawl: "index",
    place: { entry: "spielplan", pattern: "/saisons/[saison]/spiele/[spiel]", back: false },
  },
  kORunde: {
    path: (saison: string) => `/saisons/${saison}/ko-runde` as const,
    title: COPY.shared.kORunde,
    crawl: "index",
  },
  torschuetzen: {
    path: (saison: string) => `/saisons/${saison}/torschuetzen` as const,
    title: COPY.spielplan.scorers,
    crawl: "index",
  },
  /** The season's matches narrowed by what a visitor asks: a page of results, which a search engine reads but never lists. */
  spielSearch: {
    path: (saison: string) => `/saisons/${saison}/search` as const,
    title: COPY.page.spielSearch,
    crawl: "noindex",
    place: { entry: "spielplan", pattern: "/saisons/[saison]/search", back: false },
  },
  /** A club's matches of one season as a file; never `disallow`, since Google Calendar obeys robots.txt. */
  calendar: {
    path: (saison: string, team: string) => `/calendar/${saison}/${team}` as const,
    title: null,
    crawl: "noindex",
  },
  /** Kept from every crawler, since most pictures show a pupil. */
  photo: { path: (photo: string) => `/photos/${photo}` as const, title: null, crawl: "disallow" },
  about: { path: () => "/about" as const, title: COPY.page.about, crawl: "index" },
  contact: { path: () => "/contact" as const, title: COPY.page.contact, crawl: "index" },
  sponsors: { path: () => "/sponsors" as const, title: COPY.page.sponsors, crawl: "index" },
  legalNotice: { path: () => "/impressum" as const, title: COPY.page.legalNotice, crawl: "index" },
  privacyNotice: { path: () => "/datenschutz" as const, title: COPY.page.privacyNotice, crawl: "index" },
  terms: { path: () => "/terms" as const, title: COPY.page.terms, crawl: "index" },
  /** The participation agreement's Anlage 1, which a pupil accepts on registering. */
  spielordnung: { path: () => "/spielordnung" as const, title: COPY.page.spielordnung, crawl: "index" },
  /**
   * What a team's contact people and its pupils do on the site and how, linked from the menus of their areas and
   * from the mails and pages that lead there, so no search engine need list them.
   */
  guideKontakt: { path: () => "/guide/kontakt" as const, title: COPY.page.guideKontakt, crawl: "noindex" },
  guideSpieler: { path: () => "/guide/spieler" as const, title: COPY.page.guideSpieler, crawl: "noindex" },
  guideSchiedsrichter: { path: () => "/guide/schiedsrichter" as const, title: COPY.page.guideSchiedsrichter, crawl: "noindex" },
  /**
   * A coming season's application form. Never listed, in the sitemap or by a search engine, whatever its window: the
   * sitemap's one season is the season the site is on and not the one taking applications.
   */
  bewerbung: { path: (saison: string) => `/bewerbung/${saison}` as const, title: COPY.page.bewerbung, crawl: "noindex" },
  /**
   * The application's address naming no season: the form of the season whose window runs today, drawn in place under
   * that season's title, or the closed card. Unlisted as the season's address is.
   */
  bewerbungRoot: { path: () => "/bewerbung" as const, title: COPY.page.bewerbung, crawl: "noindex" },
  /** Signing in, which every page signed out offers as „Konto“. */
  signIn: { path: () => "/signin" as const, title: COPY.page.signIn, crawl: "noindex" },
  /** The passkey step a sign-in reaches where its session is to set one up, use one or is offered one. */
  signInPasskey: { path: () => "/signin/passkey" as const, title: COPY.shared.passkey, crawl: "noindex" },
  /**
   * Where every finished sign-in step lands: a route handler, not a page, which sends the session on to the page it
   * goes to next in one redirect, so nothing renders at this address and it has no title.
   */
  signInLanding: { path: () => "/signin/continue" as const, title: null, crawl: "noindex" },

  // The pages a mail opens, each answering the token its link carries.
  addressChangeConfirmation: {
    path: () => "/confirm/address" as const,
    title: COPY.page.addressChangeConfirmation,
    crawl: "disallow",
  },
  kontaktConfirmation: { path: () => "/confirm/kontakt" as const, title: COPY.page.entryConfirmation, crawl: "disallow" },
  schiedsrichterConfirmation: {
    path: () => "/confirm/schiedsrichter" as const,
    title: COPY.page.entryConfirmation,
    crawl: "disallow",
  },
  registrierungConfirmation: {
    path: () => "/confirm/spieler" as const,
    title: COPY.page.registrierungConfirmation,
    crawl: "disallow",
  },
  /**
   * Where each confirmation's answer lands, a page needing no link: the answer forgets the link's cookie, so its action
   * leads here rather than rendering the link's page again, which would read the forgotten link as no longer valid.
   */
  addressChangeDone: { path: () => "/confirm/address/done" as const, title: COPY.page.addressChangeConfirmation, crawl: "disallow" },
  kontaktConfirmationDone: { path: () => "/confirm/kontakt/done" as const, title: COPY.page.entryConfirmation, crawl: "disallow" },
  schiedsrichterConfirmationDone: {
    path: () => "/confirm/schiedsrichter/done" as const,
    title: COPY.page.entryConfirmation,
    crawl: "disallow",
  },
  registrierungConfirmationDone: {
    path: () => "/confirm/spieler/done" as const,
    title: COPY.page.registrierungConfirmation,
    crawl: "disallow",
  },
  accountErasure: { path: () => "/erasure" as const, title: COPY.page.accountErasure, crawl: "disallow" },
  /**
   * Where a deletion lands, a page needing no session: the deletion ends the caller's own, so its action leads here
   * rather than rendering the link's page again under a session that is gone.
   */
  accountErased: { path: () => "/erasure/done" as const, title: COPY.page.accountErasure, crawl: "disallow" },
  registrierung: { path: () => "/registrierung" as const, title: COPY.page.registrierung, crawl: "disallow" },
  /**
   * Where a registration lands, a page needing no link: the submit forgets the link's cookie, so its action leads here
   * rather than rendering the link's page again, which would read the forgotten link as no longer valid.
   */
  registrierungDone: { path: () => "/registrierung/done" as const, title: COPY.page.registrierung, crawl: "disallow" },

  /**
   * Konto, a signed-in person's own pages whatever they hold, outside every area: the list of its three pages, which a
   * phone opens on, and the three.
   */
  account: { path: () => "/account" as const, title: COPY.template.account, crawl: "disallow" },
  // Each of the three belongs to the list, which a phone's band leads back to.
  accountSignIn: {
    path: () => "/account/signin" as const,
    title: COPY.page.accountSignIn,
    crawl: "disallow",
    place: { entry: "account", pattern: "/account/signin" },
  },
  accountSecurity: {
    path: () => "/account/security" as const,
    title: COPY.page.accountSecurity,
    crawl: "disallow",
    place: { entry: "account", pattern: "/account/security" },
  },
  accountEntries: {
    path: () => "/account/entries" as const,
    title: COPY.page.accountEntries,
    crawl: "disallow",
    place: { entry: "account", pattern: "/account/entries" },
  },

  /**
   * Where a signed-in person lands: a route handler sending the request on to Konto for a person holding no Funktion,
   * to the one place they hold, or to the chooser between several.
   */
  area: { path: () => "/area" as const, title: null, crawl: "disallow" },
  /** The chooser between every Funktion a person holds, each its card. */
  areaRoles: { path: () => "/area/roles" as const, title: COPY.shared.overview, crawl: "disallow" },
  /**
   * A pupil's and a referee's own pages, each a season's; the address without the season, which „Funktion wechseln“ and
   * a mail lead to knowing no season, draws the Übersicht of the frame's standard season.
   */
  areaSpieler: { path: () => "/area/spieler" as const, title: COPY.shared.overview, crawl: "disallow" },
  spielerOverview: {
    path: (saison: string) => `/area/spieler/${saison}` as const,
    title: COPY.shared.overview,
    crawl: "disallow",
  },
  areaSchiedsrichter: { path: () => "/area/schiedsrichter" as const, title: COPY.shared.overview, crawl: "disallow" },
  schiedsrichterOverview: {
    path: (saison: string) => `/area/schiedsrichter/${saison}` as const,
    title: COPY.shared.overview,
    crawl: "disallow",
  },
  /** A fixture's report as its booked referee writes it, named by the two teams as the match's own page is. */
  schiedsrichterSpielbericht: {
    path: (saison: string, spiel: string) => `/area/schiedsrichter/${saison}/spielbericht/${spiel}` as const,
    title: COPY.page.spiel,
    crawl: "disallow",
  },

  teamOverview: {
    path: (team: string, saison: string) => `/area/team/${team}/${saison}` as const,
    title: COPY.shared.overview,
    crawl: "disallow",
  },
  teamSpiele: {
    path: (team: string, saison: string) => `/area/team/${team}/${saison}/spiele` as const,
    title: COPY.page.spiele,
    crawl: "disallow",
  },
  /** A match's line-up as its club's seats enter it, named by the club. */
  teamAufstellung: {
    path: (team: string, saison: string, spiel: string) => `/area/team/${team}/${saison}/spiele/${spiel}` as const,
    title: COPY.aufstellung.ofTeam,
    crawl: "disallow",
  },
  teamKader: {
    path: (team: string, saison: string) => `/area/team/${team}/${saison}/kader` as const,
    title: COPY.page.teamKader,
    crawl: "disallow",
  },
  teamRegistrierungen: {
    path: (team: string, saison: string) => `/area/team/${team}/${saison}/registrierungen` as const,
    title: COPY.page.registrierungen,
    crawl: "disallow",
  },
  /** The club's one logo, whichever season its address names. */
  teamLogo: {
    path: (team: string, saison: string) => `/area/team/${team}/${saison}/logo` as const,
    title: COPY.shared.logo,
    crawl: "disallow",
  },

  /**
   * The administration's root, which a link uses where it cannot know the season: it draws the Übersicht of the season
   * the administration works in by standard (`ROLE_ROOTS`).
   */
  admin: { path: () => "/admin" as const, title: COPY.shared.overview, crawl: "disallow" },
  adminOverview: {
    path: (saison: string) => `/admin/saisons/${saison}` as const,
    title: COPY.shared.overview,
    crawl: "disallow",
  },
  adminSaisons: { path: () => "/admin/saisons" as const, title: COPY.page.adminSaisons, crawl: "disallow" },
  /** A season's editor, named by the season. Its address lies under the season's Übersicht, and it belongs to the list. */
  adminSaison: {
    path: (saison: string) => `/admin/saisons/${saison}/settings` as const,
    title: COPY.shared.saisonName,
    crawl: "disallow",
    place: { entry: "adminSaisons", pattern: "/admin/saisons/[saison]/settings" },
  },
  adminSpiele: {
    path: (saison: string) => `/admin/saisons/${saison}/spiele` as const,
    title: COPY.page.spiele,
    crawl: "disallow",
  },
  /**
   * A matchday's editor, named by the matchday as its tab is. Its address lies under the season's Übersicht, and it
   * belongs to the Spiele list it is opened from.
   */
  adminSpieltag: {
    path: (saison: string, spieltag: string) => `/admin/saisons/${saison}/spieltage/${spieltag}` as const,
    title: null,
    crawl: "disallow",
    place: { entry: "adminSpiele", pattern: "/admin/saisons/[saison]/spieltage/[spieltag]" },
  },
  /** The match editor, named by the match's two teams as the match's own page is. */
  adminSpiel: {
    path: (saison: string, spiel: string) => `/admin/saisons/${saison}/spiele/${spiel}` as const,
    title: COPY.page.spiel,
    crawl: "disallow",
  },
  /**
   * One club's line-up for a match as the league enters it, named by the club; it belongs to the match editor, which it
   * leads back to, while the rail marks the Spiele list.
   */
  adminAufstellung: {
    path: (saison: string, spiel: string, team: string) => `/admin/saisons/${saison}/spiele/${spiel}/aufstellung/${team}` as const,
    title: COPY.aufstellung.ofTeam,
    crawl: "disallow",
    place: { entry: "adminSpiel", pattern: "/admin/saisons/[saison]/spiele/[spiel]/aufstellung/[team]" },
  },
  adminSpielorte: { path: () => "/admin/spielorte" as const, title: COPY.page.adminSpielorte, crawl: "disallow" },
  /** A venue's own page, named by the venue. */
  adminSpielort: {
    path: (spielort: string) => `/admin/spielorte/${spielort}` as const,
    title: null,
    crawl: "disallow",
  },
  adminSchiedsrichter: {
    path: () => "/admin/schiedsrichter" as const,
    title: COPY.page.adminSchiedsrichter,
    crawl: "disallow",
  },
  /** A referee's own page, named by the referee: the list's word is the person's too, so the key names the record. */
  adminSchiedsrichterRecord: {
    path: (schiedsrichter: string) => `/admin/schiedsrichter/${schiedsrichter}` as const,
    title: null,
    crawl: "disallow",
  },
  // Applications, teams, squads and registrations are a season's in the data, so their lists carry the season as
  // every season page does; venues and referees are the league's and keep addresses without one.
  adminBewerbungen: {
    path: (saison: string) => `/admin/saisons/${saison}/bewerbungen` as const,
    title: COPY.page.adminBewerbungen,
    crawl: "disallow",
  },
  // The bulk acceptance and each application belong to the list, which a phone's band leads back to, as a club's
  // editor does.
  adminBewerbungenBulk: {
    path: (saison: string) => `/admin/saisons/${saison}/bewerbungen/bulk` as const,
    title: COPY.page.adminBewerbungenBulk,
    crawl: "disallow",
    place: { entry: "adminBewerbungen", pattern: "/admin/saisons/[saison]/bewerbungen/bulk" },
  },
  /** One application, named by its school. */
  adminBewerbung: {
    path: (saison: string, bewerbung: string) => `/admin/saisons/${saison}/bewerbungen/${bewerbung}` as const,
    title: null,
    crawl: "disallow",
    place: { entry: "adminBewerbungen", pattern: "/admin/saisons/[saison]/bewerbungen/[bewerbung]" },
  },

  adminTeams: {
    path: (saison: string) => `/admin/saisons/${saison}/teams` as const,
    title: COPY.page.teams,
    crawl: "disallow",
  },
  /** A club's editor in one season, named by the club. */
  adminTeam: {
    path: (saison: string, team: string) => `/admin/saisons/${saison}/teams/${team}` as const,
    title: null,
    crawl: "disallow",
  },
  adminSpieler: {
    path: (saison: string) => `/admin/saisons/${saison}/spieler` as const,
    title: COPY.page.adminSpieler,
    crawl: "disallow",
  },
  /** A player's editor in one season, named by the player: the list's word is the person's too, so the key names the record. */
  adminSpielerRecord: {
    path: (saison: string, spieler: string) => `/admin/saisons/${saison}/spieler/${spieler}` as const,
    title: null,
    crawl: "disallow",
  },
  adminAdministrators: {
    path: () => "/admin/administrators" as const,
    title: COPY.page.adminAdministrators,
    crawl: "disallow",
  },
  adminBanList: {
    path: () => "/admin/ban-list" as const,
    title: COPY.page.adminBanList,
    crawl: "disallow",
  },
  adminReports: { path: () => "/admin/reports" as const, title: COPY.page.adminReports, crawl: "disallow" },
  /** One picture's open reports, by the picture's id. */
  adminReport: {
    path: (photo: string) => `/admin/reports/${photo}` as const,
    title: null,
    crawl: "disallow",
    place: { entry: "adminReports", pattern: "/admin/reports/[report]" },
  },
  adminErasures: {
    path: () => "/admin/erasures" as const,
    title: COPY.page.adminErasures,
    crawl: "disallow",
  },
  adminWithdrawals: {
    path: () => "/admin/withdrawals" as const,
    title: COPY.page.adminWithdrawals,
    crawl: "disallow",
  },
  adminAddressChanges: {
    path: () => "/admin/address-changes" as const,
    title: COPY.page.adminAddressChanges,
    crawl: "disallow",
  },
  adminActionLog: { path: () => "/admin/log" as const, title: COPY.page.adminActionLog, crawl: "disallow" },
  adminMails: { path: () => "/admin/mails" as const, title: COPY.page.adminMails, crawl: "disallow" },
  adminMail: {
    path: (kind: string) => `/admin/mails/${kind}` as const,
    title: null,
    crawl: "disallow",
    place: { entry: "adminMails", pattern: "/admin/mails/[kind]" },
  },
} as const satisfies Record<string, RouteEntry>;

/** A season's public pages in the order the rail lists them. */
export const SAISON_PAGES = ["saison", "spielplan", "kORunde", "tabelle", "teams", "torschuetzen"] as const satisfies ReadonlyArray<
  keyof typeof ROUTES
>;

/**
 * Each season page with the address naming no season that leads to it, so the classic footer's „Saison“ group reads
 * nothing and never waits or goes stale.
 */
export const SAISONLESS_PAGES = [
  { route: "saisons", page: "saison" },
  { route: "saisonsSpielplan", page: "spielplan" },
  { route: "saisonsKORunde", page: "kORunde" },
  { route: "saisonsTabelle", page: "tabelle" },
  { route: "saisonsTeams", page: "teams" },
  { route: "saisonsTorschuetzen", page: "torschuetzen" },
  { route: "saisonsSpielSearch", page: "spielSearch" },
] as const satisfies ReadonlyArray<{ route: keyof typeof ROUTES; page: keyof typeof ROUTES }>;

/**
 * Each role's Übersicht with its seasonless root, drawn in place in the frame's standard season rather than sent on, so
 * every link to a root is already the page, whatever season an address named before.
 */
const ROOTS = {
  adminOverview: ROUTES.admin.path(),
  spielerOverview: ROUTES.areaSpieler.path(),
  schiedsrichterOverview: ROUTES.areaSchiedsrichter.path(),
} as const;
// Each root named by its Übersicht for a reader that knows the role, and none for any other page's key.
export const ROLE_ROOTS: typeof ROOTS & Partial<Record<keyof typeof ROUTES, `/${string}`>> = ROOTS;

/** The league's own pages and its legal pages, in the order the classic footer lists them. */
export const LIGA_PAGES = ["about", "contact", "sponsors"] as const satisfies ReadonlyArray<keyof typeof ROUTES>;
/**
 * Opened rarely, the legal pages are prefetched by no link that stands on every page: a prefetch would load each one's
 * shell on every view, and a press on one waits a server round trip instead.
 */
export const LEGAL_PAGES = ["legalNotice", "privacyNotice", "terms", "spielordnung"] as const satisfies ReadonlyArray<keyof typeof ROUTES>;

/**
 * The landing's section on how a team joins the league, its fragment on `ROUTES.home`. No page links to it: the
 * fragment is kept for the copies of `/#bewerbung` people hold, which reach the section by it.
 */
export const JOIN_SECTION = "bewerbung";

/** The questions' fragment on `ROUTES.about`. */
export const QUESTIONS_SECTION = "questions";

/**
 * The query parameter a mailed link carries its token in: the name each page a mail opens reads, and the one the proxy's
 * matcher spells as a literal, since a matcher takes no variable.
 */
export const TOKEN_PARAMETER = "token";

/**
 * The one spelling of a mailed link: `route`'s page on `origin`, the token in the query, never in the path the edge
 * logs. `route` is a row of the mailed-link table, or the page would read its token from a cookie the proxy never set.
 */
export function mailedLinkTo(origin: string, route: MailedLinkRoute, token: string): string {
  return `${origin}${route.path()}?${TOKEN_PARAMETER}=${encodeURIComponent(token)}`;
}

/** A team's registration link, which its people pass on, so the token stays in the address and a pupil can open it twice. */
export const registrierungLinkTo = (origin: string, token: string) =>
  `${origin}${ROUTES.registrierung.path()}?${TOKEN_PARAMETER}=${encodeURIComponent(token)}`;

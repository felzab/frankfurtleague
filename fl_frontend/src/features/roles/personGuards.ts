import "server-only";

import { redirect } from "next/navigation";

import { withReturnAddress } from "@/core/auth/returnAddress";
import { logRefused } from "@/core/refused";
import { rolesOf, seatsAt } from "@/core/roles";
import { ROUTES } from "@/core/routes";
import { getSubjectSession } from "@/core/subject";
import { isPastPublicSaison } from "@/features/saisons/resolvers";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import type { Role } from "@/core/roles";
import type { SubjectSession } from "@/core/subject";
import type { Metadata } from "next";
import type { PersonKind } from "./queries";

/**
 * The signed-in person a page at `path` under `/area` or `/account` is drawn for, else a redirect to sign in carrying
 * `path` back, called from a page's read and never a frame's, since a redirect thrown in a frame unmounts it whole.
 */
export async function requireSubjectSession(path: string): Promise<SubjectSession> {
  const subject = await getSubjectSession();
  if (subject === null) redirect(withReturnAddress(ROUTES.signIn.path(), path));
  return subject;
}

/** The signed-in person a pupil's or a referee's page at `path` is drawn for, one holding no such Funktion sent to the landing. */
export async function requireRole(kind: PersonKind, path: string): Promise<SubjectSession> {
  const subject = await requireSubjectSession(path);
  if (!rolesOf(subject).roles.some((role) => role.kind === kind)) {
    logRefused(`/area/${kind}`, "no_role");
    redirect(ROUTES.area.path());
  }
  return subject;
}

/** One contact seat a person holds, the only Funktion a team's pages answer to. */
export type TeamSeat = Extract<Role, { kind: "kontakt" }>;

export type TeamSeats = readonly [TeamSeat, ...TeamSeat[]];

/** A team page's own address, built from its route's segments as its folders name them, `[team]/[saison]` first. */
type TeamAddress<Segments> = (segments: Segments) => string;

/**
 * The seats the signed-in person holds on exactly the team and season a team page's address names, `null` where they
 * hold none there; no session is sent to sign in, `address` carried back.
 */
async function teamSeatsAt<Segments extends { team: string; saison: string }>(
  params: Promise<Segments>,
  address: TeamAddress<Segments>,
): Promise<TeamSeats | null> {
  const segments = await params;
  const subject = await requireSubjectSession(address(segments));
  const [first, ...rest] = seatsAt(rolesOf(subject).roles, segments.team, segments.saison);
  return first === undefined ? null : [first, ...rest];
}

/**
 * A team page's metadata off `read`, memoised by the page, for the person's seat at its address, the not-found title on
 * a miss or where they hold no seat: a miss is answered rather than thrown, so the page's own turn-away is logged once.
 */
export async function teamMetadata<Segments extends { team: string; saison: string }, Read>(
  params: Promise<Segments>,
  address: TeamAddress<Segments>,
  read: (seat: TeamSeat) => Promise<Read | null>,
  metadataOf: (found: Read) => Promise<Metadata> | Metadata,
): Promise<Metadata> {
  const outcome = teamSeatsAt(params, address).then((seats) => (seats === null ? null : read(seats[0])));
  return metadataFor(outcome, metadataOf);
}

/**
 * A person holding no seat at a team page's address is sent to the landing, or, for a past season, whose seats admit
 * nobody, to the team's Übersicht there, which says the season is over.
 */
async function refuseWithoutSeat({ team, saison }: { team: string; saison: string }): Promise<never> {
  if (await isPastPublicSaison(saison)) redirect(ROUTES.teamOverview.path(team, saison));
  logRefused("/area/team/[team]/[saison]", "no_seat");
  redirect(ROUTES.area.path());
}

/**
 * The seats a team page is drawn for, which every team page's read asks first, since its layout is handed neither the
 * team nor the season and Next runs a page whatever its frame draws.
 */
export async function requireTeamSeats<Segments extends { team: string; saison: string }>(
  params: Promise<Segments>,
  address: TeamAddress<Segments>,
): Promise<TeamSeats> {
  return (await teamSeatsAt(params, address)) ?? refuseWithoutSeat(await params);
}

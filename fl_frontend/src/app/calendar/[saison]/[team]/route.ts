import { calendarFeed } from "@/features/calendar/feed";
import { getTeamPage } from "@/features/saisons/queries";
import { publicSaisonOf } from "@/features/saisons/resolvers";
import { objectIdParamOf } from "@/shared/utils/routeParams";

/** Not found wherever the club's page is, so a subscription shows nothing the site does not. */
export async function GET(_request: Request, { params }: RouteContext<"/calendar/[saison]/[team]">): Promise<Response> {
  const team = await objectIdParamOf(params, "team");
  const saison = await publicSaisonOf(params);
  const page = team === null || saison === null ? null : await getTeamPage(saison, team);
  if (page === null) return new Response(null, { status: 404 });
  // The header rather than a robots.txt entry, which Google Calendar obeys and would refuse the subscription over.
  return new Response(calendarFeed(page), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "X-Robots-Tag": "noindex" },
  });
}

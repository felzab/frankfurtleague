import { readFromBackend } from "@/core/api";
import { getAdminSession } from "@/core/auth/guards";
import { orMissing } from "@/core/errors";
import { getSubjectSession } from "@/core/subject";
import { runWithIncomingTrace } from "@/core/traceScope";
import { objectIdParamOf } from "@/shared/utils/routeParams";

const NO_STORE = { "Cache-Control": "no-store" };

const notFound = () => new Response(null, { status: 404, headers: NO_STORE });

/** Read whole before it is sent on, since the call's deadline bounds its body and a slow phone would be cut mid-picture. */
const jpegOf = async (picture: Response, headers: Record<string, string>) =>
  new Response(await picture.arrayBuffer(), { headers: { ...headers, "Content-Type": "image/jpeg" } });

/** A picture its public read may hide, for the caller the session names, and not found for anyone else. */
async function hiddenPicture(session: Promise<unknown>, endpoint: string): Promise<Response> {
  if ((await session) === null) return notFound();
  const picture = await orMissing(readFromBackend(endpoint, { authType: "admin" }));
  return picture === null ? notFound() : jpegOf(picture, NO_STORE);
}

/** The browser asks again before each use, so a removed picture is gone at the next view, and a standing one costs a 304. */
async function publicPicture(request: Request, endpoint: string): Promise<Response> {
  const held = request.headers.get("If-None-Match");
  const picture = await orMissing(readFromBackend(endpoint, { authType: "base", headers: held === null ? {} : { "If-None-Match": held } }));
  if (picture === null) return notFound();

  const etag = picture.headers.get("ETag");
  const headers = { "Cache-Control": "private, no-cache", ...(etag === null ? {} : { ETag: etag }) };
  return picture.status === 304 ? new Response(null, { status: 304, headers }) : jpegOf(picture, headers);
}

export function GET(request: Request, { params }: RouteContext<"/photos/[id]">): Promise<Response> {
  return runWithIncomingTrace(async () => {
    const id = await objectIdParamOf(params, "id");
    if (id === null) return notFound();

    const { searchParams } = new URL(request.url);
    const preview = searchParams.has("preview") ? "?preview=true" : "";
    switch (searchParams.get("view")) {
      case "own":
        return hiddenPicture(getSubjectSession(), `/api/photos/own/${id}`);
      case "admin":
        return hiddenPicture(getAdminSession(), `/api/photos/admin/${id}${preview}`);
      default:
        return publicPicture(request, `/api/photos/${id}${preview}`);
    }
  });
}

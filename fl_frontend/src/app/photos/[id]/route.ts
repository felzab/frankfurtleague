import { readFromBackend } from "@/core/api";
import { orMissing } from "@/core/errors";
import { getPhotosGetPhotoUrl } from "@/core/generated/client/sdk";
import { runWithIncomingTrace } from "@/core/traceScope";
import { objectIdParamOf } from "@/shared/utils/routeParams";

const notFound = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

export function GET(request: Request, { params }: RouteContext<"/photos/[id]">): Promise<Response> {
  return runWithIncomingTrace(async () => {
    const id = await objectIdParamOf(params, "id");
    if (id === null) return notFound();

    const held = request.headers.get("If-None-Match");
    const address = getPhotosGetPhotoUrl(id, { preview: new URL(request.url).searchParams.has("preview") });
    const picture = await orMissing(readFromBackend(address, { authType: "base", headers: held === null ? {} : { "If-None-Match": held } }));
    if (picture === null) return notFound();

    // The backend's word on how long the browser draws it unasked: a photo never, so a removed one is gone at the next view.
    const headers = new Headers({ "Cache-Control": picture.headers.get("Cache-Control") ?? "private, no-cache" });
    const etag = picture.headers.get("ETag");
    if (etag !== null) headers.set("ETag", etag);
    if (picture.status === 304) return new Response(null, { status: 304, headers });
    // Read whole before it is sent on, since the call's deadline bounds its body and a slow phone would be cut mid-picture.
    headers.set("Content-Type", "image/jpeg");
    return new Response(await picture.arrayBuffer(), { headers });
  });
}

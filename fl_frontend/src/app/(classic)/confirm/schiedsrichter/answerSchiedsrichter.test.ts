import { describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { SCHIEDSRICHTER_TEXT_VERSION } from "@/core/einwilligungWordings";
import { ROUTES } from "@/core/routes";
import { refusal, serveBackend } from "@/test-support/backend";
import { doubleNextRequest, forgottenLinks } from "@/test-support/nextRequest";
import { posted } from "@/test-support/posted";
import { thrownRedirect } from "@/test-support/thrownRedirect";

import { END, LINK_INVALID } from "../ends";

const backend = serveBackend(({ method, path }) =>
  method === "POST" && (path === "/schiedsrichter/confirmation" || path === "/schiedsrichter/confirmation/decline")
    ? new Response(null, { status: 204 })
    : undefined,
);
doubleNextRequest();

const { answerSchiedsrichter } = await import("./answerSchiedsrichter");

const TOKEN = "not-a-real-token";

// A number set aside for media productions.
const PHONE = "069 90009123";

const DONE = ROUTES.schiedsrichterConfirmationDone.path();

const ledTo = async (press: Promise<unknown>) => (await thrownRedirect(press)).address;

const confirmation = (media?: "on", { schein = true } = {}) =>
  posted({
    act: "primary",
    token: TOKEN,
    first_name: "Erika",
    last_name: "Muster",
    phone: PHONE,
    birth_date: "2000-01-01",
    text_version: SCHIEDSRICHTER_TEXT_VERSION,
    ...(media === undefined ? {} : { website_media: media }),
    ...(schein ? { schein_held: "on" } : {}),
  });

describe("the referee's answer", () => {
  // The harm: a ticked media consent stored as refused, or an unticked one as given, nothing on the page saying so; or
  // the names and number the person typed lost on the way.
  it("confirms with the names, the number and the media consent the boxes post, under the wording the page showed", async () => {
    expect(await ledTo(answerSchiedsrichter(confirmation("on")))).toBe(DONE);
    expect(await ledTo(answerSchiedsrichter(confirmation()))).toBe(DONE);

    expect(backend.sent.map(({ path, body }) => ({ path, body }))).toStrictEqual(
      [true, false].map((media) => ({
        path: "/schiedsrichter/confirmation",
        body: {
          token: TOKEN,
          first_name: "Erika",
          last_name: "Muster",
          phone: PHONE,
          birth_date: "2000-01-01",
          website_name: false,
          website_media: media,
          instagram_name: false,
          instagram_media: false,
          text_version: SCHIEDSRICHTER_TEXT_VERSION,
        },
      })),
    );
    // The next person at a shared browser opening the plain address meets no earlier link.
    expect(forgottenLinks()).toStrictEqual([{ value: undefined, path: ROUTES.schiedsrichterConfirmation.path() }]);
  });

  // The harm: a referee confirmed who never declared a licence, which the league asks of every referee before booking.
  it("sends nothing for a confirmation whose licence box is left empty, marking the box", async () => {
    expect(await answerSchiedsrichter(confirmation("on", { schein: false }))).toStrictEqual({
      ok: false,
      fieldErrors: { schein_held: COPY.shared.field.required },
    });
    expect(backend.sent).toStrictEqual([]);
  });

  // The harm: an objection handing over a birthdate or a consent the person filled in before deciding against it.
  it("objects by the token alone, whatever the fields hold", async () => {
    const objection = posted({ act: "secondary", token: TOKEN, birth_date: "2000-01-01", website_name: "on", website_media: "on" });

    expect(await ledTo(answerSchiedsrichter(objection))).toBe(`${DONE}?end=objected`);
    expect(backend.sent.map(({ method, path, body }) => ({ method, path, body }))).toStrictEqual([
      { method: "POST", path: "/schiedsrichter/confirmation/decline", body: { token: TOKEN } },
    ]);
  });

  // The harm: a link lapsed since the page opened reaching the stale-page line over a form still standing, in place of
  // the card saying the link holds no more; the three answers read the one set, so this case holds them all.
  it("ends a link lapsed since the page opened as the link no longer valid", async () => {
    backend.answerWith(({ method, path }) =>
      method === "POST" && path === "/schiedsrichter/confirmation" ? refusal("link_expired") : undefined,
    );

    expect(await answerSchiedsrichter(confirmation())).toStrictEqual({ ok: true, value: LINK_INVALID });
  });
});

// The harm: a referee whose confirmation another tab saved reads a dead link, and doubts that the answer counted.
describe("the referee's press on an entry confirmed since the page opened", () => {
  // Both writes refuse as a confirmed entry does, and the link's view names the day; an objection erases the entry, so
  // no other answer can stand.
  const ANSWERED_ON = "2026-11-20";
  const confirmedAlready = () =>
    backend.answerWith(({ method, path }) => {
      if (method !== "POST") return undefined;
      if (path === "/schiedsrichter/confirmation" || path === "/schiedsrichter/confirmation/decline") return refusal("confirmation_exists");
      return path === "/schiedsrichter/confirmation/view" ? { state: "confirmed", answered_at: ANSWERED_ON } : undefined;
    });

  it("reaches the done page after a confirmation, saying the earlier choices stand", async () => {
    confirmedAlready();
    expect(await ledTo(answerSchiedsrichter(confirmation()))).toBe(`${DONE}?end=kept`);

    expect(backend.sent.map(({ path }) => path)).toStrictEqual(["/schiedsrichter/confirmation"]);
    expect(forgottenLinks()).toStrictEqual([{ value: undefined, path: ROUTES.schiedsrichterConfirmation.path() }]);
  });

  it("names the confirmation and its day after an objection", async () => {
    confirmedAlready();
    expect(await answerSchiedsrichter(posted({ act: "secondary", token: TOKEN }))).toMatchObject({
      ok: true,
      value: { tone: "info", title: COPY.shared.end.doneOn(END.confirmed.title, ANSWERED_ON) },
    });

    expect(forgottenLinks()).toStrictEqual([{ value: undefined, path: ROUTES.schiedsrichterConfirmation.path() }]);
  });
});

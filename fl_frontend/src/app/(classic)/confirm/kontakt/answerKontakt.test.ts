import { describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { SEAT_TEXT_VERSION } from "@/core/einwilligungWordings";
import { ROUTES } from "@/core/routes";
import { refusal, serveBackend } from "@/test-support/backend";
import { doubleNextRequest, forgottenLinks } from "@/test-support/nextRequest";
import { posted } from "@/test-support/posted";
import { thrownRedirect } from "@/test-support/thrownRedirect";

import { END } from "../ends";

import type { FLBewerbungEinwilligungViewAnsweredState } from "@/core/generated/client/types";

const backend = serveBackend(({ method, path }) =>
  method === "POST" && path === "/bewerbungen/confirmation" ? new Response(null, { status: 204 }) : undefined,
);
doubleNextRequest();

const { answerKontakt, objectKontakt } = await import("./answerKontakt");

const TOKEN = "not-a-real-token";

const DONE = ROUTES.kontaktConfirmationDone.path();

const ANSWERED_ON = "2026-11-20";

const CONFIRMATION = {
  act: "primary",
  token: TOKEN,
  birth_date: "2000-01-01",
  text_version: SEAT_TEXT_VERSION,
};

const ledTo = async (press: Promise<unknown>) => (await thrownRedirect(press)).address;

const FORGOTTEN = [{ value: undefined, path: ROUTES.kontaktConfirmation.path() }];

const answeredAs = (state: FLBewerbungEinwilligungViewAnsweredState) =>
  backend.answerWith(({ method, path }) => {
    if (method !== "POST") return undefined;
    if (path === "/bewerbungen/confirmation") return refusal("bewerbung_seat_already_answered");
    return path === "/bewerbungen/confirmation/view" ? { state, answered_at: ANSWERED_ON } : undefined;
  });

describe("a contact person's answer", () => {
  // The harm: a ticked consent stored as refused, or an unticked one as given, nothing on the page saying so.
  it("confirms with the consents the boxes' ticks post, under the wording the page showed", async () => {
    expect(await ledTo(answerKontakt(posted({ ...CONFIRMATION, whatsapp: "on" })))).toBe(DONE);
    expect(await ledTo(answerKontakt(posted({ ...CONFIRMATION, website_media: "on" })))).toBe(DONE);

    expect(backend.sent.map(({ body }) => body)).toStrictEqual(
      [
        { whatsapp: true, website_media: false, instagram_media: false },
        { whatsapp: false, website_media: true, instagram_media: false },
      ].map((ticks) => ({ answer: "given", token: TOKEN, birth_date: "2000-01-01", text_version: SEAT_TEXT_VERSION, ...ticks })),
    );
    // The next person at a shared browser opening the plain address meets no earlier link.
    expect(forgottenLinks()).toStrictEqual(FORGOTTEN);
  });

  // The harm: an objection handing over a birthdate or a consent the person filled in before deciding against it.
  it("objects by the token alone, whatever the fields hold", async () => {
    const objection = posted({ act: "secondary", token: TOKEN, birth_date: "2000-01-01", whatsapp: "on", website_media: "on" });

    expect(await ledTo(answerKontakt(objection))).toBe(`${DONE}?end=objected`);
    expect(await ledTo(objectKontakt(posted({ act: "primary", token: TOKEN })))).toBe(`${DONE}?end=objected`);

    expect(backend.sent.map(({ body }) => body)).toStrictEqual([
      { answer: "declined", token: TOKEN },
      { answer: "declined", token: TOKEN },
    ]);
  });
});

// The harm: a person whose answer another tab saved reads a stale page or a dead link, and doubts that the answer counted.
describe("a contact person's press on a seat answered since the page opened", () => {
  it("reaches the done page where the answer pressed is the one standing, a confirmation's saying its earlier choices stand", async () => {
    answeredAs("confirmed");
    expect(await ledTo(answerKontakt(posted(CONFIRMATION)))).toBe(`${DONE}?end=kept`);
    answeredAs("declined");
    expect(await ledTo(objectKontakt(posted({ token: TOKEN })))).toBe(`${DONE}?end=objected`);

    expect(forgottenLinks()).toStrictEqual(FORGOTTEN);
  });

  it("names the other answer and its day where that one stands", async () => {
    answeredAs("declined");
    expect(await answerKontakt(posted(CONFIRMATION))).toMatchObject({
      ok: true,
      value: { tone: "danger", title: COPY.shared.end.doneOn(END.objected.title, ANSWERED_ON) },
    });
    answeredAs("confirmed");
    expect(await answerKontakt(posted({ act: "secondary", token: TOKEN }))).toMatchObject({
      ok: true,
      value: { tone: "info", title: COPY.shared.end.doneOn(END.confirmed.title, ANSWERED_ON) },
    });

    expect(forgottenLinks()).toStrictEqual(FORGOTTEN);
  });
});

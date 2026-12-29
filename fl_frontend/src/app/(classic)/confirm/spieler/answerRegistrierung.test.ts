import { describe, expect, it } from "vitest";

import { SPIELER_TEXT_VERSION } from "@/core/einwilligungWordings";
import { ROUTES } from "@/core/routes";
import { refusal, serveBackend } from "@/test-support/backend";
import { doubleNextRequest, forgottenLinks } from "@/test-support/nextRequest";
import { posted } from "@/test-support/posted";
import { thrownRedirect } from "@/test-support/thrownRedirect";

const backend = serveBackend(({ method, path }) =>
  method === "POST" && path === "/registrierungen/confirmation" ? new Response(null, { status: 204 }) : undefined,
);
doubleNextRequest();

const { answerRegistrierung } = await import("./answerRegistrierung");

const TOKEN = "not-a-real-token";

const ledTo = async (press: Promise<unknown>) => (await thrownRedirect(press)).address;

const confirmation = (media?: "on") =>
  posted({
    act: "primary",
    token: TOKEN,
    birth_date: "2008-03-14",
    text_version: SPIELER_TEXT_VERSION,
    instagram_name: "on",
    ...(media === undefined ? {} : { website_media: media }),
  });

describe("the pupil's answer", () => {
  // The harm: an answer the page refuses before it is sent, or a ticked media consent stored as refused, or an unticked
  // one as given, nothing on the page saying so.
  it("confirms with each box under its own name and the wording the page showed", async () => {
    expect(await ledTo(answerRegistrierung(confirmation("on")))).toBe(ROUTES.registrierungConfirmationDone.path());
    expect(await ledTo(answerRegistrierung(confirmation()))).toBe(ROUTES.registrierungConfirmationDone.path());

    expect(backend.sent.map(({ path, body }) => ({ path, body }))).toStrictEqual(
      [true, false].map((media) => ({
        path: "/registrierungen/confirmation",
        body: {
          token: TOKEN,
          birth_date: "2008-03-14",
          website_name: false,
          website_media: media,
          instagram_name: true,
          instagram_media: false,
          text_version: SPIELER_TEXT_VERSION,
        },
      })),
    );
    // The next person at a shared browser opening the plain address meets no earlier pupil's link.
    expect(forgottenLinks()).toStrictEqual([{ value: undefined, path: ROUTES.registrierungConfirmation.path() }]);
  });

  // The harm: a pupil whose confirmation another tab saved reads a dead link, and doubts that the answer counted.
  it("reaches the done page where another tab confirmed since the page opened, saying the earlier choices stand", async () => {
    backend.answerWith(({ method, path }) =>
      method === "POST" && path === "/registrierungen/confirmation" ? refusal("confirmation_exists") : undefined,
    );

    expect(await ledTo(answerRegistrierung(confirmation()))).toBe(`${ROUTES.registrierungConfirmationDone.path()}?end=kept`);
    expect(forgottenLinks()).toStrictEqual([{ value: undefined, path: ROUTES.registrierungConfirmation.path() }]);
  });
});

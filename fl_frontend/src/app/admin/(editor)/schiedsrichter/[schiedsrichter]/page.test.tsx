import { describe, expect, it } from "vitest";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";

import type { FLOutboxStatus, FLSchiedsrichterSingleResponse } from "@/core/generated/client/types";
import type { ReactElement } from "react";
import type { SchiedsrichterEditor } from "./SchiedsrichterEditor";

const ID = "64b0000000000000000000a1";

const state = { read: null as unknown };

/** An entry asked on 1 November and not yet answered, its last confirmation mail sent without trouble. */
const unanswered = (delivery: FLOutboxStatus | null): FLSchiedsrichterSingleResponse => ({
  schiedsrichter: {
    id: ID,
    name: "Mia Muster",
    schule: null,
    default_payment: 20,
    kontakt: { email: "mia@example.org", phone: null },
    confirmation: { sent_at: "2026-11-01", deadline: "2026-11-15" },
    einwilligung: null,
    inactive_since: null,
    reactivation_mails_link: false,
    state: "valid",
    version: 2,
  },
  delivery,
});

/** The same entry once its person confirmed through the link. */
const confirmed = (delivery: FLOutboxStatus | null): FLSchiedsrichterSingleResponse => {
  const read = unanswered(delivery);
  return {
    ...read,
    schiedsrichter: {
      ...read.schiedsrichter,
      state: "confirmed",
      einwilligung: { confirmed_at: "2026-11-03", media: false, scope: "internal" },
    },
  };
};

const sent: FLOutboxStatus = { state: "sent", delivery: null, undeliverable: false };
const barred: FLOutboxStatus = { state: "barred", delivery: null, undeliverable: true };

serveBackend(({ method, path }) => (method === "GET" && path === `/schiedsrichter/${ID}` ? state.read : undefined));
signedInRequest();

const { default: SchiedsrichterEditorPage } = await import("./page");

async function chipsFor(read: FLSchiedsrichterSingleResponse) {
  state.read = read;
  const editor = (await SchiedsrichterEditorPage({
    params: Promise.resolve({ schiedsrichter: ID }),
    searchParams: Promise.resolve({}),
  })) as ReactElement<Parameters<typeof SchiedsrichterEditor>[0]>;
  const { chip, flag } = editor.props;
  return { chip, flag };
}

async function dangerFor(read: FLSchiedsrichterSingleResponse) {
  state.read = read;
  const editor = (await SchiedsrichterEditorPage({
    params: Promise.resolve({ schiedsrichter: ID }),
    searchParams: Promise.resolve({}),
  })) as ReactElement<Parameters<typeof SchiedsrichterEditor>[0]>;
  return editor.props.danger;
}

const retired = (read: FLSchiedsrichterSingleResponse, mailsLink: boolean): FLSchiedsrichterSingleResponse => ({
  ...read,
  schiedsrichter: { ...read.schiedsrichter, inactive_since: "2026-11-20", reactivation_mails_link: mailsLink },
});

/* Bringing back a referee the return mails a fresh link: a question naming no mail leaves the administrator surprised
   by one, and one naming a mail never sent misleads the other way. */
describe("the return of a retired referee", () => {
  it("names the referee it mails where the read says it mails one, and nobody where it does not", async () => {
    expect(await dangerFor(retired(unanswered(sent), true))).toStrictEqual({
      kind: "reactivate",
      facts: [{ label: ADMIN_COPY.facts.mailTo, value: { record: "Mia Muster" } }],
    });
    expect(await dangerFor(retired(unanswered(sent), false))).toStrictEqual({ kind: "reactivate", facts: [] });
  });
});

/* The confirmation mail's trouble is the one sign on the referee's page that the league's mails to them go unheard: a
   chip dropped or put in the state's place leaves the administrator reading the entry as reached. */
describe("the chips after a referee's name", () => {
  it("set the state's chip, then the mail's trouble", async () => {
    expect(await chipsFor(unanswered(barred))).toStrictEqual({
      chip: { tone: "warn", label: COPY.shared.state.unconfirmed },
      flag: { tone: "danger", label: ADMIN_COPY.saison.addressBarred },
    });
  });

  it("set the state's chip alone where the mail met none", async () => {
    expect(await chipsFor(unanswered(sent))).toStrictEqual({
      chip: { tone: "warn", label: COPY.shared.state.unconfirmed },
      flag: undefined,
    });
    expect(await chipsFor(confirmed(null))).toStrictEqual({ chip: { tone: "success", label: COPY.shared.state.confirmed }, flag: undefined });
  });
});

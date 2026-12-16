import { describe, expect, it, vi } from "vitest";

import { actionLogGetActionLogBodyQOneMax } from "@/core/generated/zod/inputs";
import { byOptions } from "@/features/action-log/filters";
import { refusal, serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";

import type { FLActionLogByOptionsResponse, FLActionLogFilterPayload, FLActionLogListResponse } from "@/core/generated/client/types";
import type { ListMore, ListSearch } from "@/kit/ListTable";
import type { TableBody } from "@/kit/Table";

const state = { answer: null as unknown };

// A server function, which the page hands the list's „Mehr laden“ and a client reaches over the network: no case presses it.
vi.mock("@/features/action-log/actions", () => ({ loadActionLog: () => Promise.resolve({ ok: true, value: { rows: [], cursor: null } }) }));

const HELD: FLActionLogByOptionsResponse = { by_options: ["anna@example.net", "system"] };

const backend = serveBackend(({ method, path }) => {
  if (method === "GET" && path === "/action_log/by_options") return HELD;
  return method === "POST" && path === "/action_log/view" ? state.answer : undefined;
});
signedInRequest();

const { default: ActionLogPage } = await import("./page");

const answer = (overrides: Partial<FLActionLogListResponse>): FLActionLogListResponse => ({
  action_log: [],
  cursor: null,
  ...overrides,
});

type Drawn = {
  props: {
    filters: Promise<unknown>;
    list: { search: ListSearch; content: Promise<{ table: TableBody; more: ListMore }> };
  };
};

const pageOf = async (searchParams: Record<string, string | string[]>) =>
  (await ActionLogPage({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) })) as unknown as Drawn;

async function read(searchParams: Record<string, string | string[]>) {
  const page = await pageOf(searchParams);
  // Both, as the list template awaits both: the toolbar's filters and the list come of one read.
  const [, content] = await Promise.all([page.props.filters, page.props.list.content]);
  return { ...content, search: page.props.list.search };
}

const askedFor = () => backend.sent.flatMap(({ path, body }) => (path === "/action_log/view" ? [body as FLActionLogFilterPayload] : []));

describe("the Protokoll's reads", () => {
  /* A next page read past the filters would run on with rows the page says it left out. */
  it("carries the address's filters into every later read", async () => {
    state.answer = answer({ cursor: "a".repeat(24) });
    const id = byOptions(["system"]).at(0)?.id ?? "";
    const { more } = await read({ by: id, type: "ban", time: "30-days" });
    expect(more.carry).toStrictEqual({ by: "system", type: "ban", time: "30-days" });
  });

  /* A read of the whole log ahead of the chosen actor's doubles what a filtered view costs, every row of it scanned. */
  it("reads the log once for a chosen „Wer“, by the actor its option stands for", async () => {
    state.answer = answer({});
    const id = byOptions(["system"]).at(0)?.id ?? "";
    await read({ by: id });
    expect(askedFor().map(({ by }) => by)).toStrictEqual(["system"]);
  });

  /* The filter cannot show a value it does not offer, so honouring one would empty a list under a select reading „Alle“. */
  it("reads the whole log for a `by` it does not hold", async () => {
    state.answer = answer({});
    const { more, table } = await read({ by: "gone@example.net" });
    expect(askedFor().map(({ by }) => by)).toStrictEqual([null]);
    expect(more.carry).toStrictEqual({});
    expect(table.empty.kind).toBe("none");
  });

  /* A search dropped on a reload or a shared link shows the whole log under a field that seems to narrow it. */
  it("reads the address's search, shows it in the field and keeps it on the next page", async () => {
    state.answer = answer({ cursor: "a".repeat(24) });
    const { more, search } = await read({ q: " Birke ", type: "ban" });
    expect(askedFor().map(({ q }) => q)).toStrictEqual(["Birke"]);
    expect(search.address).toStrictEqual({ name: "q", value: "Birke" });
    expect(more.query).toBe("Birke");
  });

  /* A row words its fixture and its season, which the store does not hold, so the typed words sent whole find nothing. */
  it("reads a fixture and a season searched as a row words them by their stored values", async () => {
    state.answer = answer({});
    await read({ q: "Saison 2028 · Spiel 3" });
    expect(askedFor()).toMatchObject([{ q: null, saison_id: "2028", spiel_nr: 3 }]);
  });

  /* A search past the read's bound, which only a hand-typed address holds, would fail the page rather than narrow it. */
  it("reads the whole log for a search past the read's bound", async () => {
    state.answer = answer({});
    const { search } = await read({ q: "x".repeat(actionLogGetActionLogBodyQOneMax + 1) });
    expect(askedFor().map(({ q }) => q)).toStrictEqual([null]);
    expect(search.address?.value).toBe("");
  });

  /* An outage answering „Noch keine Einträge.“ would read as a log with nothing in it. */
  it("leaves a failed read to the boundary", async () => {
    state.answer = refusal("database_failed", { status: 503 });
    await expect(read({})).rejects.toMatchObject({ name: "APIBadStatusError", statusCode: 503, serverErrorCode: "database_failed" });
  });
});

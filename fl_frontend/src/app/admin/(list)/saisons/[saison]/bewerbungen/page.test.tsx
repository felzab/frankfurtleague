import { describe, expect, it } from "vitest";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { STANDING_CHIP } from "@/features/bewerbungen/standing";
import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";
import { FRAME_2027 } from "@/test-support/spielFixtures";

import type { FLBewerbungListRow } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";
import type { ListTable } from "@/kit/ListTable";
import type { ComponentProps, ReactElement } from "react";

const state = { read: null as unknown };

serveBackend(({ method, path, search }) => {
  if (method !== "GET") return undefined;
  if (path === "/saisons/frame") return FRAME_2027;
  return path === "/bewerbungen" && search.get("saison_id") === "2028" ? state.read : undefined;
});
signedInRequest();

const { default: BewerbungenPage } = await import("./page");

const row = (overrides: Partial<FLBewerbungListRow>) =>
  ({
    id: "a",
    name: "Lessing",
    status: "submitted",
    submitted_at: "2026-11-01",
    seats_confirmed: 2,
    seats_asked: 3,
    duplicate: false,
    unmailed: false,
    undeliverable: false,
    ...overrides,
  }) as FLBewerbungListRow;

async function chips(...rows: readonly FLBewerbungListRow[]): Promise<ReadonlyArray<ChipProps | undefined>> {
  state.read = { bewerbungen: rows, saison: { status: "future" } };
  const page = (await BewerbungenPage({ params: Promise.resolve({ saison: "2028" }), searchParams: Promise.resolve({}) })) as {
    props: { children: ReactElement<ComponentProps<typeof ListTable>> };
  };
  return page.props.children.props.table.rows.map(({ chip }) => chip);
}

describe("a row's chip", () => {
  /* The application goes on its day with nobody told, so the list is where an administrator catches a seat never mailed. */
  it("says a seat was never sent ahead of the standing and of a Dublette", async () => {
    const notSent = { tone: "warn", label: COPY.shared.state.linkNotSent };

    expect(await chips(row({ unmailed: true }), row({ unmailed: true, duplicate: true }), row({}))).toStrictEqual([
      notSent,
      notSent,
      STANDING_CHIP.incomplete,
    ]);
  });

  /* Read as „Unvollständig“, a mistyped address is a person who has not answered yet, and nobody corrects it in time. */
  it("says a seat no mail reaches ahead of the standing", async () => {
    expect(await chips(row({ undeliverable: true }))).toStrictEqual([{ tone: "danger", label: ADMIN_COPY.delivery.undeliverable }]);
  });
});

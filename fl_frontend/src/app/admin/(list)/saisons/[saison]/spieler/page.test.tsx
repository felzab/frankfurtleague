import { expect, it } from "vitest";

import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";
import { FRAME_2027 } from "@/test-support/spielFixtures";

import type { FLSpielerAdminRow } from "@/core/generated/client/types";
import type { ListTable } from "@/kit/ListTable";
import type { ComponentProps, ReactElement } from "react";

const row = (spieler_id: string, consents: Pick<FLSpielerAdminRow, "instagram_name" | "instagram_media">) =>
  ({
    spieler_id,
    first_name: "Mila",
    last_name: "Muster",
    team_id: "t",
    team_name: "Lessing",
    inactive_since: null,
    ...consents,
  }) as FLSpielerAdminRow;

serveBackend(({ method, path }) => {
  if (method !== "GET") return undefined;
  if (path === "/saisons/frame") return FRAME_2027;
  if (path === "/saisons") return { saisons: [] };
  return path === "/spieler"
    ? {
        spieler: [
          row("no-name", { instagram_name: false, instagram_media: true }),
          row("no-photo", { instagram_name: true, instagram_media: false }),
        ],
      }
    : undefined;
});
signedInRequest();

const { default: SpielerPage } = await import("./page");

async function listed(state: string): Promise<readonly string[]> {
  const page = (await SpielerPage({ params: Promise.resolve({ saison: "2027" }), searchParams: Promise.resolve({ state }) })) as {
    props: { children: ReactElement<ComponentProps<typeof ListTable>> };
  };
  return page.props.children.props.table.rows.map(({ id }) => id);
}

/* Swapped, the two filters look right and an administrator posts photos of pupils who refused them. */
it("lists under each Instagram filter the pupils who refused that and nothing else", async () => {
  expect([await listed("unnamedOnInstagram"), await listed("unpicturedOnInstagram")]).toStrictEqual([["no-name"], ["no-photo"]]);
});

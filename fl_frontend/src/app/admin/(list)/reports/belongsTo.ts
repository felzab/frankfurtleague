import { ROUTES } from "@/core/routes";
import { spielName } from "@/features/spiele/blocks";
import { personName } from "@/features/spieler/spielerName";

import type { Words } from "@/core/copy";
import type { FLReportRow } from "@/core/generated/client/types";
import type { Route } from "next";

/** The player, the team or the match a reported picture belongs to, `href` null where no season holds an editor of it. */
export function belongsTo(picture: FLReportRow["belongs_to"]): { noun: "photo" | "logo"; name: Words; href: Route | null } {
  const { saison_id: saison } = picture;
  switch (picture.kind) {
    case "spieler":
      return {
        noun: "photo",
        name: { record: personName(picture) },
        href: saison === null ? null : ROUTES.adminSpielerRecord.path(saison, picture.spieler_id),
      };
    case "team":
      return { noun: "logo", name: { record: picture.name }, href: saison === null ? null : ROUTES.adminTeam.path(saison, picture.team_id) };
    case "spiel":
      return {
        noun: "photo",
        name: spielName(picture.team1, picture.team2),
        href: ROUTES.adminSpiel.path(picture.saison_id, picture.spiel_id),
      };
  }
}

import { COPY } from "./copy/shared";
import { FLTrikotFarbe } from "./generated/client/types";

/**
 * Copied from the league's colour sheet: a changed hex recolours every row stored under its slug and contradicts every
 * acceptance mail already sent, which states the hex to the school.
 */
const TRIKOT_HEX = {
  schwarz: "#111111",
  weiss: "#f5f5f5",
  grau: "#8a9199",
  braun: "#7a4a28",
  bordeaux: "#8e2430",
  rot: "#e52521",
  koralle: "#ff5f37",
  orange: "#f47b20",
  gold: "#e9a928",
  gelb: "#fff84f",
  limette: "#a8c83a",
  hellgruen: "#75db06",
  gruen: "#0e7615",
  smaragd: "#008f68",
  tuerkis: "#00a6a6",
  cyan: "#1ba8c8",
  hellblau: "#74d3fc",
  meerblau: "#5a87d6",
  blau: "#2455c3",
  dunkelblau: "#142b63",
  flieder: "#d49cf1",
  violett: "#7138b5",
  magenta: "#c52a87",
  rosa: "#e14b9a",
} as const satisfies Record<FLTrikotFarbe, `#${string}`>;

export const TRIKOT_FARBEN: readonly { readonly value: FLTrikotFarbe; readonly label: string; readonly hex: `#${string}` }[] = Object.values(
  FLTrikotFarbe,
).map((value) => ({ value, label: COPY.team.trikotFarbeName[value], hex: TRIKOT_HEX[value] }));

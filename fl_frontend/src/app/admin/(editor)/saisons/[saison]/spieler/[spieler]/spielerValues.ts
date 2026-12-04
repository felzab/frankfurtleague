import type { FLSpielerSaisonAdminResponse } from "@/core/generated/client/types";

export type SpielerValues = {
  first_name: string;
  last_name: string;
  birth_date: string | null;
  nummer: string;
  position: string;
  stufe: string;
  rolle: string;
};

export function valuesOf({ person, kader }: FLSpielerSaisonAdminResponse): SpielerValues {
  return {
    first_name: person.first_name,
    last_name: person.last_name ?? "",
    birth_date: person.birth_date,
    nummer: kader.nummer ?? "",
    position: kader.position ?? "",
    stufe: kader.stufe ?? "",
    rolle: kader.rolle ?? "",
  };
}

/** The write takes a birthdate; the editor's draft holds the values the save judges, so the browser asks the same. */
export const requiredOf = ({
  birth_date,
}: Readonly<Pick<Record<keyof SpielerValues, unknown>, "birth_date">>): readonly (keyof SpielerValues)[] =>
  birth_date === null || birth_date === "" ? ["birth_date"] : [];

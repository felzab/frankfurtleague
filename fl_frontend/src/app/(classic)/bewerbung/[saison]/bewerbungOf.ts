import { IDEMPOTENCY_KEY_FIELD } from "@/core/idempotencyKey";

import type { FLKontaktSeat } from "@/core/generated/client/types";

type Posted = Readonly<Record<string, unknown>>;

const orNull = (value: unknown): unknown => (value === "" || value === undefined ? null : value);

/** Anything but digits stays text, so the write's rule refuses it under its box. */
function figure(value: unknown): unknown {
  if (typeof value !== "string") return orNull(value);
  return /^\d+$/.test(value) ? Number(value) : orNull(value);
}

const seatOf = (posted: Posted, seat: FLKontaktSeat) => ({
  first_name: posted[`kontakte.${seat}.first_name`],
  last_name: posted[`kontakte.${seat}.last_name`],
  email: posted[`kontakte.${seat}.email`],
  phone: posted[`kontakte.${seat}.phone`],
});

/**
 * The new school's fields post only while its switch stands, so posted they outrank the picker's club, which the write
 * refuses beside them; a Trainer who also holds another seat has no boxes and takes that seat's details, which the write
 * holds equal, and one nobody named is sent as none.
 */
export function bewerbungOf(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) return raw;
  const posted = raw as Posted;
  const isNewSchool = posted["schule.team_name"] !== undefined;
  const trainer = posted["kontakte.trainer_is_also"];
  const also = trainer === "none" ? null : orNull(trainer);
  return {
    [IDEMPOTENCY_KEY_FIELD]: posted[IDEMPOTENCY_KEY_FIELD],
    saison_id: posted.saison_id,
    // Absent for a new school, which the lane sends as no club; a pick left empty is no value, which it refuses.
    team_id: isNewSchool ? undefined : orNull(posted.team_id),
    schule: isNewSchool
      ? {
          team_name: posted["schule.team_name"],
          full_name: posted["schule.full_name"],
          schulform: orNull(posted["schule.schulform"]),
          website_url: orNull(posted["schule.website_url"]),
          address: {
            street: posted["schule.address.street"],
            house_number: posted["schule.address.house_number"],
            postcode: posted["schule.address.postcode"],
            district: posted["schule.address.district"],
            city: posted["schule.address.city"],
          },
        }
      : null,
    kontakte: {
      ansprechperson: seatOf(posted, "ansprechperson"),
      stellvertretung: seatOf(posted, "stellvertretung"),
      trainer: trainer === "none" ? null : seatOf(posted, also === "ansprechperson" || also === "stellvertretung" ? also : "trainer"),
      trainer_is_also: also,
    },
    trikot: { existing_set: posted["trikot.existing_set"], wunschfarbe: orNull(posted["trikot.wunschfarbe"]) },
    kader: { expected_size: figure(posted["kader.expected_size"]), good_spieler: figure(posted["kader.good_spieler"]) },
    stufengroesse: figure(posted.stufengroesse),
    wunschgegner: orNull(posted.wunschgegner),
  };
}

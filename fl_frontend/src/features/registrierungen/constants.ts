import type { FLRegistrierungMinAgeYears } from "@/core/generated/client/types";

// For a page that only states the floor: the confirmation page, which judges a birthdate, takes the served `minimum_age`,
// since judging it against this copy could refuse where the endpoint accepts.
export const REGISTRIERUNG_MIN_AGE = 16 satisfies FLRegistrierungMinAgeYears;

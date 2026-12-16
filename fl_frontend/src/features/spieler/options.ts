import { COPY } from "@/core/copy/shared";
import { FLSpielerPosition, FLSpielerRolle } from "@/core/generated/client/types";

import { orderStufen } from "./spielerName";

import type { FLSpielerStufe } from "@/core/generated/client/types";
import type { Option } from "@/kit/OptionList";

/** The empty box, which the write reads as no value. */
const NONE: Option = { id: "", label: COPY.shared.notProvided };

/**
 * The same empty box on the pupil's own form, which takes a pick back: „Nicht hinterlegt“ words a record's missing fact
 * for whoever keeps the record, not a choice a pupil makes.
 */
const NO_PICK: Option = { id: "", label: COPY.shared.noValue };

const positions = (): readonly Option[] => Object.values(FLSpielerPosition).map((position) => ({ id: position, label: { record: position } }));

export const positionChoices = (): readonly Option[] => [NO_PICK, ...positions()];

export const positionOptions = (): readonly Option[] => [NONE, ...positions()];

const stufenOf = (stufen: readonly FLSpielerStufe[]): readonly Option[] =>
  orderStufen(stufen).map((stufe) => ({ id: stufe, label: { record: stufe } }));

export const stufeChoices = (allowed: readonly FLSpielerStufe[]): readonly Option[] => [NO_PICK, ...stufenOf(allowed)];

/** `held` is a level the row holds that the season stopped offering, which the write still takes for that row. */
export const stufeOptions = (allowed: readonly FLSpielerStufe[], held: FLSpielerStufe | null = null): readonly Option[] => [
  NONE,
  ...stufenOf([...allowed, ...(held === null ? [] : [held])]),
];

/** The two roles, each another live row of the squad holds closed with its note, as the write refuses a second holder. */
export const rolleOptions = (taken: readonly FLSpielerRolle[]): readonly Option[] => [
  NONE,
  ...Object.values(FLSpielerRolle).map((rolle): Option => {
    const option = { id: rolle, label: COPY.kader.rolleOption[rolle] };
    return taken.includes(rolle) ? { ...option, isDisabled: true, note: COPY.shared.field.taken } : option;
  }),
];

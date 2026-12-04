import { describe, expect, it } from "vitest";
import { z } from "zod";

import { boxesOf, rulesOf } from "./boxRules";
import { COPY } from "./copy/shared";
import * as inputs from "./generated/zod/inputs";

import type { Copy } from "./copy";

const rulesFor = (input: z.ZodType, examples?: Readonly<Record<string, Copy>>) => rulesOf(boxesOf(input), examples);

// The harm: a box whose rule the browser's pass misses is refused only after the press, behind the passkey touch the
// touch and everything typed in its dialog lost, and a rule stricter than the input refuses what the server takes.
describe("a box's rule read off its lane's input", () => {
  it("is required where no empty value passes, and never for a switch", () => {
    expect(rulesFor(z.object({ name: z.string().min(1), note: z.string().nullable(), shown: z.boolean() }))).toStrictEqual({
      name: { required: true },
    });
  });

  it("holds the text's length", () => {
    expect(rulesFor(z.object({ code: z.string().min(5).max(5) }))).toStrictEqual({ code: { required: true, minLength: 5, maxLength: 5 } });
  });

  it("holds the patterns of every shape its text may take", () => {
    expect(rulesFor(z.object({ phone: z.union([z.string().regex(/^\d+$/u), z.string().regex(/^\+\d+$/u)]).nullable() }))).toStrictEqual({
      phone: { patterns: [String.raw`^\d+$`, String.raw`^\+\d+$`] },
    });
  });

  it("holds the figure's bounds, an exclusive one moved a step inward", () => {
    expect(rulesFor(z.object({ fee: z.int().gt(0).max(500) }))).toStrictEqual({
      fee: { required: true, min: 1, max: 500, example: COPY.shared.field.exampleDigits },
    });
  });

  it("names the example its lane declares, each row of a list by `*`", () => {
    const minute = COPY.shared.field.exampleDigits;
    expect(
      rulesFor(z.object({ scorers: z.array(z.object({ minute: z.string().max(6).nullable() })) }), { "scorers.*.minute": minute }),
    ).toStrictEqual({ "scorers.*.minute": { maxLength: 6, example: minute } });
  });

  // A new backend field with a pattern of its own would lose its example and with it the browser's pattern check.
  it("names an example for every phone and shirt-number pattern of the contract", () => {
    const patterns = Object.entries(inputs).flatMap(([name, value]) => {
      if (!(value instanceof RegExp)) return [];
      if (/(?:Phone|PhoneOne)RegExp$/u.test(name)) return [{ name, value, example: COPY.shared.field.examplePhone }];
      return /Nummer(?:One)?RegExp$/u.test(name) ? [{ name, value, example: COPY.shared.field.exampleDigits }] : [];
    });
    expect(patterns).not.toHaveLength(0);
    expect(
      patterns.map(({ name, value }) => ({ name, example: rulesFor(z.object({ box: z.string().regex(value) })).box?.example })),
    ).toStrictEqual(patterns.map(({ name, example }) => ({ name, example })));
  });
});

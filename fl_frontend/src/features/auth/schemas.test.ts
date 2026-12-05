import { describe, expect, it } from "vitest";
import { z } from "zod";

import { boxesOf, rulesOf } from "@/core/boxRules";
import { COPY } from "@/core/copy/shared";

import { AddressSchema, SignInAddressSchema } from "./schemas";

// The harm: an address the browser's check let through reads „Etwas ist schiefgelaufen“ under its box, since a refine
// raises no format issue, and the person learns nothing of what to type.
describe("an address box's example", () => {
  it.each([
    ["a ban's or an erasure's", AddressSchema],
    ["a sign-in's", SignInAddressSchema],
  ])("is the address example on %s box, its lane declaring none", (_, schema) => {
    expect(rulesOf(boxesOf(z.object({ email: schema }))).email?.example).toBe(COPY.shared.field.exampleAddress);
  });
});

describe("an address a person will sign in at", () => {
  /* The API takes every atext character and the sign-in library does not: a grant there admits nobody, and a change onto
     it locks its person out, the sign-in answering as sent and no code ever coming. */
  it("refuses an address the sign-in library refuses, and takes a plain one", () => {
    expect(SignInAddressSchema.safeParse("a~b@example.net").success).toBe(false);
    expect(SignInAddressSchema.safeParse("anna@example.net").success).toBe(true);
  });
});

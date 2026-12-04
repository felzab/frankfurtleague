"use server";

import { z } from "zod";

import { action, numberBox, PAGE_HOLDER } from "@/core/action";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { bewerbungenPostKontaktSeat, bewerbungenResendKontaktConfirmation } from "@/core/generated/client/sdk";
import {
  BewerbungenPostKontaktSeatBody,
  BewerbungenPostKontaktSeatParams,
  BewerbungenResendKontaktConfirmationParams,
} from "@/core/generated/zod/inputs";

const { shape } = BewerbungenPostKontaktSeatBody;

/**
 * The dry run refuses an address or a number another person of the application holds on its box, and a finished
 * season's application on the line, before the touch.
 */
export const writeBewerbungSeat = action({
  lane: "admin",
  passkey: true,
  dryRun: true,
  name: "writeBewerbungSeat",
  input: z.object({
    id: BewerbungenPostKontaktSeatParams.shape.bewerbung_id,
    seat: BewerbungenPostKontaktSeatParams.shape.seat,
    first_name: shape.first_name,
    last_name: shape.last_name,
    email: shape.email,
    phone: shape.phone,
    version: numberBox(shape.version),
    ...PAGE_HOLDER,
  }),
  boxes: ["first_name", "last_name", "email", "phone"],
  examples: {
    first_name: COPY.shared.field.exampleFirstName,
    last_name: COPY.shared.field.exampleLastName,
    email: COPY.shared.field.exampleAddress,
    phone: COPY.shared.field.examplePhone,
  },
  // The holder is the touch's to judge, and no field of the seat's body.
  run: async ({ id, seat, holder: _holder, ...person }, { dryRun }) => {
    const written = await bewerbungenPostKontaktSeat(id, seat, person, { dry_run: dryRun });
    // A passing dry run answers 204, which the client reads as no body: nothing was written to name.
    if (!written) return { ok: true, value: undefined };
    return { ok: true, value: undefined, note: ADMIN_COPY.sentTo(written.email) };
  },
});

/** A finished season's application takes no link, which the backend's refusal says on the status line. */
export const sendBewerbungSeatLink = action({
  lane: "admin",
  name: "sendBewerbungSeatLink",
  input: BewerbungenResendKontaktConfirmationParams,
  run: async ({ bewerbung_id: id, seat }) => {
    await bewerbungenResendKontaktConfirmation(id, seat);
    return { ok: true, value: undefined };
  },
});

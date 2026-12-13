import { COPY } from "@/core/copy/shared";
import { TextField } from "@/kit/TextField";

/** The address first, as the one thing the referee confirms at: they give their name and telephone number there. */
export function SchiedsrichterFields() {
  return (
    <>
      <TextField
        label={COPY.shared.emailAddress}
        name="email"
        kind="email"
      />
      <TextField
        label={COPY.shared.payment}
        name="default_payment"
        holds={5}
        kind="digits"
        unit={COPY.shared.unit.euro}
      />
    </>
  );
}

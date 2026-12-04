import { COPY } from "@/core/copy/shared";
import { TextField } from "@/kit/TextField";

/** The Grund is mailed to the address, so it holds no names. */
export function BanFields() {
  return (
    <>
      <TextField
        label={COPY.shared.emailAddress}
        name="email"
        kind="email"
      />
      <TextField
        label={COPY.shared.reason}
        name="ban_reason"
        kind="text"
        description={COPY.shared.noNames}
      />
    </>
  );
}

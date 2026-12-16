import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { TextField } from "@/kit/TextField";

/** The Grund is mailed to the address, so it holds no names. */
export function BanFields({ address }: { address?: string }) {
  return (
    <>
      <TextField
        label={COPY.shared.emailAddress}
        name="email"
        kind="email"
        defaultValue={address}
      />
      <TextField
        label={COPY.shared.reason}
        name="ban_reason"
        kind="text"
        description={ADMIN_COPY.banList.reasonDescription}
      />
    </>
  );
}

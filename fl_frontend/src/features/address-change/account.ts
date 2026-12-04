import { accountStandsAt } from "@/core/auth/accounts";
import { addressChangeGetAddressChangeAddress } from "@/core/generated/client/sdk";

import type { FLAddressChangeAddressPayload } from "@/core/generated/client/types";

/** Whether an account stands at the new address, which refuses the change, the address itself staying inside this call. */
export async function accountAtNewAddress(key: FLAddressChangeAddressPayload): Promise<boolean> {
  const { email } = await addressChangeGetAddressChangeAddress(key);
  return email !== null && (await accountStandsAt(email));
}

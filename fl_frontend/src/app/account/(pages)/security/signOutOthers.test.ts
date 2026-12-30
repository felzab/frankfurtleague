import { describe, expect, it } from "vitest";

import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";

const HOLDER = "viele-geraete@example.org";

serveBackend();
const { store } = signedInRequest({ email: HOLDER });

const { signOutOthers } = await import("./signOutOthers");

// The loss nobody would see: a device left signed in past the hundred rows the library's own list reads.
describe("the sign-out of the account's other devices", () => {
  it("ends every other session of the account however many stand, and keeps this one", async () => {
    const [row] = store.session;
    if (row === undefined) throw new Error("the arrival wrote no session");
    for (let index = 0; index < 120; index += 1) store.session.push({ ...row, id: `device-${String(index)}`, token: `token-${String(index)}` });

    expect(await signOutOthers({ holder: HOLDER })).toStrictEqual({ ok: true, value: undefined });
    expect(store.session).toStrictEqual([row]);
  });
});

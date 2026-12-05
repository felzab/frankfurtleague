import { describe, expect, it } from "vitest";

import { memoryAdapterDouble, memoryStore, ORIGIN, registerAuthDoubles, sessionByCode } from "@/test-support/authDoubles";
import { serveBackend } from "@/test-support/backend";
import { arriveWith, doubleNextRequest } from "@/test-support/nextRequest";
import { answerAt, NO_RECORDS, SEAT } from "@/test-support/subjectFixtures";

const STORE = "__flSignOutOthersStore";

doubleNextRequest();
registerAuthDoubles({
  specifiers: {
    "@better-auth/mongo-adapter": memoryAdapterDouble(STORE),
  },
});

const store = memoryStore(STORE);

// Under the base path the client sends it on.
serveBackend(({ path: endpoint }) => answerAt(`/api${endpoint}`, { ...NO_RECORDS, seats: [SEAT], account: true }));

// Imported here rather than at the top: `vi.doMock` reaches only the modules imported after it.
const { signOutOthers } = await import("./signOutOthers");
const { auth } = await import("@/core/auth/library");

/** Answers every guard below as one request would: the cookie they read off `headers()`. */
function arriveAs(cookie: string): void {
  arriveWith({ ...ORIGIN, cookie });
}

// The loss nobody would see: a device left signed in past a list's page.
describe("the sign-out of the account's other devices", () => {
  it("ends every other session of the account however many stand, and keeps this one", async () => {
    const { cookie, row } = await sessionByCode(auth, store, "viele-geraete@example.org");
    for (let index = 0; index < 120; index += 1) store.session.push({ ...row, id: `device-${String(index)}`, token: `token-${String(index)}` });
    arriveAs(cookie);

    expect(await signOutOthers({ holder: "viele-geraete@example.org" })).toStrictEqual({ ok: true, value: undefined });
    expect(store.session.filter((session) => session.userId === row.userId)).toStrictEqual([row]);
  });
});

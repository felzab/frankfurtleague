import { beforeEach, onTestFinished } from "vitest";

import { asSignInIdentifier } from "@/core/emailAddress";
import {
  ADMIN_EMAIL,
  answerTheLookup,
  GRANTED,
  madeByPasskey,
  memoryAdapterDouble,
  memoryStore,
  ORIGIN,
  registerAuthDoubles,
  sessionByCode,
} from "@/test-support/authDoubles";
import { arriveWith, doubleNextRequest } from "@/test-support/nextRequest";
import { NO_RECORDS } from "@/test-support/subjectFixtures";

import type { SubjectSession } from "@/core/subject";
import type { MemoryStore, StoreFault } from "@/test-support/authDoubles";
import type { LookupFixture } from "@/test-support/subjectFixtures";

/**
 * Who a request arrives as: nobody, or a person signed in at `email` holding `records`, an administrator's grant
 * beside them where `admin` is set.
 */
export type Visitor = null | { email: string; records?: Partial<SubjectSession["records"]>; admin?: boolean };

const ADMINISTRATOR: Visitor = { email: ADMIN_EMAIL, admin: true };

const STORE = "__flSignedInRequestStore";

const fixtureOf = ({ records = {}, admin = false }: NonNullable<Visitor>): LookupFixture => ({
  ...(admin ? GRANTED : NO_RECORDS),
  ...records,
  account: true,
});

/**
 * Signs every case in as `visitor`, an administrator by passkey as every admin guard asks, until `arriveAs` names another,
 * for a subject the file imports after this call, since the doubles reach only the modules imported after it.
 */
export function signedInRequest(visitor: Visitor = ADMINISTRATOR): {
  /** Signs a fresh session in for `next` and arrives with its cookie, or with none for nobody. */
  arriveAs: (next: Visitor) => Promise<void>;
  /**
   * The rows the library holds, read as `store.<table>` after the act and judged by id, since a committed transaction
   * writes each table it touched anew, so a table or a row held from before it is stale.
   */
  store: MemoryStore;
  /** The store failing what `fault` names for the rest of the case, as one gone away fails it. */
  failStore: (fault: StoreFault) => void;
  /** Every sign-in mail the code owed through the Postausgang since the case began, rendered as the drain sends it. */
  outbox: ReturnType<typeof registerAuthDoubles>;
} {
  let current: Visitor = visitor;
  let failing: StoreFault | undefined;
  // The visitor's own address alone: any other read goes on to the case's answer, which names it.
  answerTheLookup((email) => (current !== null && email === asSignInIdentifier(current.email) ? fixtureOf(current) : undefined));
  doubleNextRequest();
  const outbox = registerAuthDoubles({
    specifiers: { "@better-auth/mongo-adapter": memoryAdapterDouble(STORE, (operation, query) => failing?.(operation, query)) },
  });
  const store = memoryStore(STORE);

  const arriveAs = async (next: Visitor): Promise<void> => {
    current = next;
    if (next === null) {
      arriveWith(ORIGIN);
      return;
    }

    // Imported at the arrival, after every double above, so the library is the one the subject loads.
    const { auth } = await import("@/core/auth/library");
    const { cookie, row } = await sessionByCode(auth, store, next.email);
    if (next.admin === true) madeByPasskey(store, row);
    arriveWith({ ...ORIGIN, cookie });
  };

  // After `doubleNextRequest`'s own, which empties the request first, and bounded past Vitest's ten seconds for a hook,
  // since the first arrival pays the library's cold import, which loads after the doubles and outlasts ten under load.
  beforeEach(async () => {
    for (const rows of Object.values(store)) rows.length = 0;
    await arriveAs(visitor);
  }, 30_000);

  const failStore = (fault: StoreFault): void => {
    failing = fault;
    onTestFinished(() => {
      failing = undefined;
    });
  };

  return { arriveAs, store, failStore, outbox };
}

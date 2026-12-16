// @vitest-environment jsdom
import { useState } from "react";

import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { ACCOUNT_COPY } from "@/core/copy/account";
import { COPY } from "@/core/copy/shared";
import { browserClientDouble } from "@/test-support/browserClientDouble";
import { dryRunAction } from "@/test-support/dryRunAction";
import { renderUnderNext } from "@/test-support/nextContexts";

import { AccountBox, AccountRows } from "./AccountBox";
import { TextField } from "./TextField";
import { ToastRegion } from "./Toast";

import type { ActionAnswer } from "@/core/action";

const passkey = vi.hoisted(() => ({ prompt: vi.fn() }));

vi.mock("@/core/auth/browserClient", () => browserClientDouble(passkey.prompt));

const PASSKEY = COPY.shared.passkeys;
const REFUSAL = COPY.shared.failure.stale;
/** The box's own done word, which is not its verb's. */
const OWN_WORD = COPY.shared.toast.linkSent;
const CONSEQUENCE = ACCOUNT_COPY.passkeys.endsDevices;
/** The question's name: a toast is an alert dialog too. */
const QUESTION = COPY.shared.question(PASSKEY, "delete");

/** The question's own act button, beside „Zurück“. */
const confirmIn = (question: HTMLElement, verb: keyof typeof COPY.shared.verb) =>
  within(question).getByRole("button", { name: COPY.shared.verb[verb] });

// The harm: a refusal closing the question shows its reason nowhere, and „Gelöscht“ after „Konto löschen“, which has
// only sent a link, tells the person the account is gone.
describe("a Konto box's act behind a question", () => {
  it("keeps the question open with a refusal, and once done says the box's own word in one toast", async () => {
    const run = vi
      .fn<() => Promise<ActionAnswer<unknown>>>()
      .mockResolvedValueOnce({ ok: false, reason: REFUSAL })
      .mockResolvedValueOnce({ ok: true, value: undefined });
    renderUnderNext(
      <>
        <AccountBox
          title={PASSKEY}
          description={ACCOUNT_COPY.passkeys.description}
          act={{
            run,
            button: { confirm: { verb: "delete", subject: PASSKEY, consequence: CONSEQUENCE, tone: "danger" } },
            done: OWN_WORD,
          }}
        />
        <ToastRegion frame="rail" />
      </>,
    );

    await userEvent.click(screen.getByRole("button", { name: COPY.shared.withObject(PASSKEY, "delete") }));
    const question = screen.getByRole("alertdialog", { name: QUESTION });
    await userEvent.click(confirmIn(question, "delete"));
    await within(question).findByText(REFUSAL);

    await userEvent.click(confirmIn(question, "delete"));
    await screen.findByRole("alertdialog", { name: OWN_WORD });
    await waitFor(() => expect(screen.queryByRole("alertdialog", { name: QUESTION })).toBeNull());
    expect(run).toHaveBeenCalledTimes(2);
    // The box's word alone: the box's line says nothing, nor does the question's verb raise a toast of its own.
    expect([screen.getAllByRole("alertdialog").length, screen.getByRole("status").textContent]).toStrictEqual([1, ""]);
  });
});

// The harm: an administrator's address change refused after the touch, which then has to be given again for the
// corrected address, where the dry run would have shown the refusal on the box first.
describe("a Konto box's act behind the passkey touch, its dry run declared", () => {
  it("shows its dry run's refusal on the box asking no touch, and once it passes asks the touch, then runs the act", async () => {
    const HOLDER = "anna@example.com";
    const order: string[] = [];
    const run = async (_formData: FormData, dryRun?: boolean): Promise<ActionAnswer<unknown>> => {
      order.push(dryRun === true ? "dry run" : "act");
      // The first dry run refuses the address on its box; the next passes.
      return order.length === 1 ? { ok: false, fieldErrors: { email: COPY.shared.field.taken } } : { ok: true, value: undefined };
    };
    passkey.prompt.mockImplementationOnce(async () => {
      order.push("touch");
      return { data: { status: true }, error: null };
    });
    renderUnderNext(
      <>
        <AccountBox
          title={COPY.shared.emailAddress}
          description={ACCOUNT_COPY.address.description}
          act={{
            run: dryRunAction(run),
            dryRun: true,
            button: { label: COPY.shared.withObject(COPY.shared.link, "send") },
            done: OWN_WORD,
            touch: { holder: HOLDER },
          }}>
          <TextField
            label={COPY.shared.addressChange.new}
            name="email"
            kind="email"
          />
        </AccountBox>
        <ToastRegion frame="rail" />
      </>,
    );
    const send = screen.getByRole("button", { name: COPY.shared.withObject(COPY.shared.link, "send") });

    await userEvent.type(screen.getByRole("textbox"), "anna.neu@example.com");
    await userEvent.click(send);
    expect(await screen.findByText(COPY.shared.field.taken)).toBeTruthy();
    expect([order, screen.getByRole<HTMLInputElement>("textbox").value]).toStrictEqual([["dry run"], "anna.neu@example.com"]);

    await waitFor(() => expect(send.hasAttribute("data-pending")).toBe(false));
    await userEvent.clear(screen.getByRole("textbox"));
    await userEvent.type(screen.getByRole("textbox"), "anna.zwei@example.com");
    await userEvent.click(send);
    await screen.findByRole("alertdialog", { name: OWN_WORD });
    expect(order).toStrictEqual(["dry run", "dry run", "touch", "act"]);
  });
});

/** A person's devices box, whose one act signs the other devices out and so takes itself away. */
function DevicesBox() {
  const [devices, setDevices] = useState(2);
  return (
    <AccountBox
      title={ACCOUNT_COPY.devices.title}
      description={ACCOUNT_COPY.devices.description(devices)}
      act={
        devices > 1
          ? {
              run: async () => {
                setDevices(1);
                return { ok: true, value: undefined };
              },
              button: { confirm: { verb: "signOut", subject: ACCOUNT_COPY.devices.allOthers, tone: "primary" } },
              done: COPY.shared.toast.othersSignedOut,
            }
          : undefined
      }
    />
  );
}

/** A box of passkeys and no act of its own, each row's removal taking its own row away, behind the touch where `touch`. */
function PasskeyRows({ kept = ["Laptop", "Handy"], touch = false }: { kept?: string[]; touch?: boolean }) {
  const [names, setNames] = useState(kept);
  return (
    <AccountBox
      title={PASSKEY}
      description={ACCOUNT_COPY.passkeys.description}
      act={undefined}>
      <AccountRows
        rows={names.map((name) => ({
          id: name,
          name: { record: name },
          detail: COPY.shared.passkey,
          remove: {
            verb: "delete",
            subject: COPY.shared.passkey,
            consequence: CONSEQUENCE,
            ...(touch ? { touch: true } : {}),
            run: async () => {
              setNames((left) => left.filter((shown) => shown !== name));
              return { ok: true, value: undefined };
            },
          },
        }))}
      />
    </AccountBox>
  );
}

// The harm: a press in the wrong row goes unseen, and deleting the one passkey still at hand locks an administrator out.
describe("the question before a Konto box's row act", () => {
  it("names the row it was asked from", async () => {
    renderUnderNext(<PasskeyRows />);
    const [, second] = screen.getAllByRole("button", { name: COPY.shared.verb.delete });
    if (second === undefined) throw new Error("no second row drawn");
    await userEvent.click(second);

    const value = within(screen.getByRole("alertdialog", { name: COPY.shared.question(COPY.shared.passkey, "delete") })).getByRole(
      "definition",
    );
    expect(value.textContent).toBe(`Handy\n${COPY.shared.passkey}`);
  });
});

// The harm: a keyboard or screen-reader user whose act removed the button they pressed starts again at the page's top.
describe("the focus once a Konto box's row act takes its own row away", () => {
  it("lands on the box's first control", async () => {
    renderUnderNext(<PasskeyRows />);
    const [first] = screen.getAllByRole("button", { name: COPY.shared.verb.delete });
    if (first === undefined) throw new Error("no row drawn");
    await userEvent.click(first);
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: COPY.shared.verb.delete }));

    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: COPY.shared.verb.delete })));
  });
});

// The harm: a keyboard or screen-reader user whose act took the page's last control starts again at the page's top.
describe("the focus once a Konto box's act takes the box's last control", () => {
  it("lands on the box's title", async () => {
    renderUnderNext(<DevicesBox />);
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.withObject(ACCOUNT_COPY.devices.allOthers, "signOut") }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: COPY.shared.verb.signOut }));

    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: ACCOUNT_COPY.devices.title })));
  });

  it("lands on the box's title too where a touched row act took it after its question closed", async () => {
    const touch = Promise.withResolvers<{ data: null; error: null }>();
    onTestFinished(() => touch.resolve({ data: null, error: null }));
    passkey.prompt.mockImplementationOnce(() => touch.promise);
    renderUnderNext(
      <PasskeyRows
        kept={["Laptop"]}
        touch
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.delete }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: COPY.shared.verb.delete }));
    // The question closed before the touch, so React Aria gave the focus back to the row's button, which still stands.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: COPY.shared.verb.delete })));

    await act(async () => touch.resolve({ data: null, error: null }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: PASSKEY })));
  });
});

describe("a locked Konto box", () => {
  const reason = COPY.template.draftUnsaved;

  // The harm: a locked button is no submit button, and a form without one still submits on Enter from a lone field.
  it("runs nothing on Enter from its field", async () => {
    const run = vi.fn<() => Promise<ActionAnswer<unknown>>>();
    renderUnderNext(
      <AccountBox
        title={PASSKEY}
        description={ACCOUNT_COPY.passkeys.description}
        act={{ run, button: { label: COPY.shared.withObject(PASSKEY, "setUp") }, done: COPY.shared.toast.done.setUp, locked: reason }}>
        <input
          aria-label={COPY.shared.name}
          name="name"
        />
      </AccountBox>,
    );

    await userEvent.type(screen.getByRole("textbox"), "Laptop{Enter}");
    expect(run).not.toHaveBeenCalled();
  });
});

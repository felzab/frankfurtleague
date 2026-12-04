// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { IDEMPOTENCY_KEY_FIELD } from "@/core/idempotencyKey";
import { ROUTES } from "@/core/routes";
import { TURNSTILE_FIELD } from "@/core/turnstileToken";
import { renderUnderNext } from "@/test-support/nextContexts";

import { OneShotEnd, OneShotForm } from "./OneShot";
import { TextField } from "./TextField";

import type { ActionAnswer } from "@/core/action";
import type { ReactNode } from "react";
import type { EndState, OneShotActs } from "./OneShot";

/** The options the form's check rendered Cloudflare's widget with, whose callbacks the case calls as Cloudflare would. */
let widget: Record<string, unknown> | undefined;

/** Cloudflare's callback of that name, as the widget was handed it. */
const cloudflare = (name: string) => {
  const callback = widget?.[name];
  if (typeof callback !== "function") throw new Error(`the widget was rendered without its ${name}`);
  return (...args: unknown[]) => act(() => void Reflect.apply(callback, undefined, args));
};

// Cloudflare's script, loaded before the form mounts: jsdom fetches no script, and the check renders its widget through
// these calls of the client-side rendering page alone.
beforeEach(() => {
  widget = undefined;
  vi.stubGlobal("turnstile", {
    render: (_: HTMLElement, options: Record<string, unknown>) => {
      widget = options;
      return "widget";
    },
    reset: () => undefined,
    remove: () => undefined,
  });
});

const REFUSED: ActionAnswer<EndState> = { ok: false, reason: COPY.shared.failure.tooManyAttempts };

const form = (run: (formData: FormData) => Promise<ActionAnswer<EndState>>, fields?: ReactNode) => (
  <OneShotForm
    rules={{}}
    head={<h1>{COPY.shared.help}</h1>}
    run={run}
    acts={{ primary: COPY.shared.verb.next }}
    botCheck={{ siteKey: "key" }}
    replays>
    {fields}
  </OneShotForm>
);

const press = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: COPY.shared.verb.next })));

describe("a form anybody may send", () => {
  // The harm: a press with no token is refused on the server in words that tell the visitor nothing they can do.
  it("sends nothing while the check holds no token, and says the check's own sentence", async () => {
    const run = vi.fn(async () => REFUSED);
    renderUnderNext(form(run));
    // Cloudflare asks the visitor to click, so no token is minted until they do.
    cloudflare("before-interactive-callback")();

    await press();

    expect(run).not.toHaveBeenCalled();
    expect(screen.getByText(COPY.shared.botCheck)).toBeTruthy();
  });

  // The harm: a retry carrying a new key, after an answer lost on its way, stores a second application; an edit sent
  // under the old key is answered as the press before it, the edit stored nowhere and nothing on the page saying so.
  it("posts each press's token, the last press's key on a retry, and a new key once a field changed", async () => {
    const run = vi.fn<(formData: FormData) => Promise<ActionAnswer<EndState>>>(async () => REFUSED);
    renderUnderNext(
      form(
        run,
        <TextField
          label={COPY.shared.firstName}
          name="first_name"
          kind="text"
        />,
      ),
    );
    // Each press spends the token it posts, and Cloudflare mints the next one after it.
    const minted = cloudflare("callback");

    minted("first");
    await press();
    minted("second");
    await press();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Mia" } });
    minted("third");
    await press();

    const [first, retry, edited] = run.mock.calls.map(([sent]) => sent);
    expect([first, retry, edited].map((sent) => sent?.get(TURNSTILE_FIELD))).toStrictEqual(["first", "second", "third"]);
    expect(first?.get(IDEMPOTENCY_KEY_FIELD)).toBeTruthy();
    expect(retry?.get(IDEMPOTENCY_KEY_FIELD)).toBe(first?.get(IDEMPOTENCY_KEY_FIELD));
    expect(edited?.get(IDEMPOTENCY_KEY_FIELD)).toBeTruthy();
    expect(edited?.get(IDEMPOTENCY_KEY_FIELD)).not.toBe(first?.get(IDEMPOTENCY_KEY_FIELD));
  });
});

const REFUSAL = { verb: "oppose", subject: COPY.shared.entry, consequence: COPY.shared.addressChange.previousStays } as const;
const QUESTION = COPY.shared.question(REFUSAL.subject, REFUSAL.verb);
const OPPOSE = COPY.shared.verb.oppose;

const refusalForm = (run: (formData: FormData) => Promise<ActionAnswer<EndState>>, acts: OneShotActs) => (
  <OneShotForm
    rules={{}}
    head={<h1>{COPY.shared.help}</h1>}
    run={run}
    acts={acts}
  />
);

/** The question's own press, the red one inside it. */
const confirmIn = async () => within(await screen.findByRole("alertdialog", { name: QUESTION })).getByRole("button", { name: OPPOSE });

// The harm: a refusal ends what the link offered, the entry deleted, on one stray press.
describe("a mailed page's refusal", () => {
  it("asks before it posts, posting nothing when the question closes unanswered", async () => {
    const run = vi.fn<(formData: FormData) => Promise<ActionAnswer<EndState>>>(async () => REFUSED);
    renderUnderNext(refusalForm(run, { primary: COPY.page.entryConfirmation, refusal: REFUSAL }));
    const refusal = screen.getByRole("button", { name: OPPOSE });

    await userEvent.click(refusal);
    await userEvent.click(within(await screen.findByRole("alertdialog", { name: QUESTION })).getByRole("button", { name: COPY.shared.back }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBe(null));

    await userEvent.click(refusal);
    await screen.findByRole("alertdialog", { name: QUESTION });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBe(null));
    expect(run).not.toHaveBeenCalled();

    await userEvent.click(refusal);
    await userEvent.click(await confirmIn());
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(run.mock.calls[0]?.[0].get("act")).toBe("secondary");
    // A form that declares no replay posts no key: its action sends none, and a second press meets the first's answer.
    expect(run.mock.calls[0]?.[0].has(IDEMPOTENCY_KEY_FIELD)).toBe(false);
  });

  it("asks as the page's one act too, and posts as its main act", async () => {
    const run = vi.fn<(formData: FormData) => Promise<ActionAnswer<EndState>>>(async () => REFUSED);
    renderUnderNext(refusalForm(run, { refusal: REFUSAL }));

    await userEvent.click(screen.getByRole("button", { name: OPPOSE }));
    expect(run).not.toHaveBeenCalled();
    await userEvent.click(await confirmIn());

    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(run.mock.calls[0]?.[0].get("act")).toBe("primary");
  });
});

// The harm: the done card takes the form's place and the pressed button leaves with the form, so the focus falls to the
// page's body: a keyboard user starts again from the page's top, and a screen reader says nothing of the outcome.
describe("a one-shot form's end", () => {
  it("takes the focus at its title as it replaces the form", async () => {
    const end: EndState = {
      tone: "success",
      title: COPY.shared.toast.linkSent,
      next: { label: COPY.shared.end.toAccount, href: ROUTES.home.path() },
    };
    renderUnderNext(<OneShotEnd>{refusalForm(async () => ({ ok: true, value: end }), { primary: COPY.shared.verb.next })}</OneShotEnd>);

    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.next }));

    const title = await screen.findByRole("heading", { name: end.title });
    expect(document.activeElement).toBe(title);
    // Out of the tab order, and under the kit's focus look rather than the browser's own ring.
    expect([title.tabIndex, title.getAttribute("data-kit-focus")]).toStrictEqual([-1, ""]);
  });
});

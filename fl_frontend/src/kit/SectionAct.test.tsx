// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { renderUnderNext } from "@/test-support/nextContexts";

import { SectionAct } from "./SectionAct";
import { ToastRegion } from "./Toast";

import type { ActionAnswer } from "@/core/action";

const SWAP = { verb: "swap", object: COPY.page.teams } as const;
const LABEL = COPY.shared.withObject(SWAP.object, SWAP.verb);
const DONE: ActionAnswer = { ok: true, value: undefined };
const REFUSAL = COPY.shared.failure.stale;

/** An act on the inputs a section holds, the frame's toast region beside it. */
const page = (inputs: ReadonlyArray<unknown>, run: (confirm?: string) => Promise<ActionAnswer>) => (
  <>
    <SectionAct
      acts={[{ act: SWAP, run }]}
      inputs={inputs}
    />
    <ToastRegion frame="rail" />
  </>
);

describe("a section's act", () => {
  // The harm: a refusal standing beside inputs that no longer hold what was refused, or a done act said as
  // „Gespeichert“ on a line that moves the page, rather than in its own word.
  it("drops a refusal once one of its inputs changes, and says a done act in its verb's toast", async () => {
    const run = vi.fn<() => Promise<ActionAnswer>>().mockResolvedValueOnce({ ok: false, reason: REFUSAL }).mockResolvedValueOnce(DONE);
    const { rerender } = renderUnderNext(page(["a", "b"], run));
    await userEvent.click(screen.getByRole("button", { name: LABEL }));
    await screen.findByText(REFUSAL);

    rerender(page(["a", "c"], run));
    expect(screen.queryByText(REFUSAL)).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: LABEL }));
    await screen.findByRole("alertdialog", { name: COPY.shared.toast.done.swap });
    expect(screen.getByRole("status").textContent).toBe("");
  });
});

// The harm: a write whose dry run owes a question, such as whom it mails, never asked it and so never sent.
describe("a section's act its write holds back for a question", () => {
  const ASKED: ActionAnswer = { ok: false, ask: { subject: COPY.page.teams, confirm: "mails-2" } };
  const QUESTION = COPY.shared.question(COPY.page.teams, "swap");

  it("asks it, and once confirmed sends the press again with the question's token", async () => {
    const run = vi.fn<(confirm?: string) => Promise<ActionAnswer>>().mockResolvedValueOnce(ASKED).mockResolvedValueOnce(DONE);
    renderUnderNext(page(["a", "b"], run));
    await userEvent.click(screen.getByRole("button", { name: LABEL }));

    const question = await screen.findByRole("alertdialog", { name: QUESTION });
    await userEvent.click(within(question).getByRole("button", { name: COPY.shared.verb.swap }));

    await screen.findByRole("alertdialog", { name: COPY.shared.toast.done.swap });
    expect(run.mock.calls).toStrictEqual([[undefined], ["mails-2"]]);
  });

  it("declined, sends nothing more and shows no line", async () => {
    const run = vi.fn<(confirm?: string) => Promise<ActionAnswer>>().mockResolvedValue(ASKED);
    renderUnderNext(page(["a", "b"], run));
    await userEvent.click(screen.getByRole("button", { name: LABEL }));

    const question = await screen.findByRole("alertdialog", { name: QUESTION });
    await userEvent.click(within(question).getByRole("button", { name: COPY.shared.back }));

    await waitFor(() => expect(screen.queryByRole("alertdialog", { name: QUESTION })).toBeNull());
    expect([run.mock.calls.length, screen.getByRole("status").textContent]).toStrictEqual([1, ""]);
  });
});

// @vitest-environment jsdom
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished } from "vitest";

import { COPY } from "@/core/copy/shared";
import { renderUnderNext } from "@/test-support/nextContexts";

import { ConfirmDialog } from "./ConfirmDialog";

import type { ActionAnswer } from "@/core/action";

const NAME = COPY.page.adminSpielorte;
const DONE: ActionAnswer = { ok: true, value: undefined };

describe("the kit's confirmation", () => {
  // The harm: a refused retirement closing its question, the reason it was refused shown nowhere.
  it("stays open on a refused act, its reason in the status line beside the acts", async () => {
    const reason = COPY.shared.failure.stale;
    renderUnderNext(
      <ConfirmDialog
        question={{ verb: "retire", subject: NAME, consequence: COPY.kader.deregisterConsequence, tone: "danger" }}
        trigger={{ label: COPY.shared.verb.retire }}
        onConfirm={async () => ({ ok: false, reason })}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.retire }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: COPY.shared.verb.retire }));

    const question = await screen.findByRole("alertdialog");
    await within(question).findByText(reason);
  });

  // The harm: Escape pressed while the act runs closing the question, so its refusal, still on its way, is shown nowhere.
  it("keeps Escape from closing it while its act runs, and lets it again once the act has answered", async () => {
    const answer = Promise.withResolvers<ActionAnswer>();
    onTestFinished(() => answer.resolve(DONE));
    renderUnderNext(<RetireQuestion onConfirm={() => answer.promise} />);
    await retireThroughTheQuestion();

    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog")).toBeTruthy();

    await act(async () => answer.resolve({ ok: false, reason: COPY.shared.failure.stale }));
    const question = screen.getByRole("alertdialog");
    await within(question).findByText(COPY.shared.failure.stale);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  // The harm: a screen reader opening the question hears its title and not what the act does.
  it("is described by its consequence", async () => {
    renderUnderNext(<RetireQuestion onConfirm={async () => DONE} />);
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.retire }));

    const described = screen.getByRole("alertdialog").getAttribute("aria-describedby");
    expect(described === null ? null : document.getElementById(described)?.textContent).toBe(COPY.kader.deregisterConsequence);
  });
});

/** A retirement's question, opened by its own button. */
function RetireQuestion({ onConfirm }: { onConfirm: () => Promise<ActionAnswer> }) {
  return (
    <ConfirmDialog
      question={{ verb: "retire", subject: NAME, consequence: COPY.kader.deregisterConsequence, tone: "danger" }}
      trigger={{ label: COPY.shared.verb.retire }}
      onConfirm={onConfirm}
    />
  );
}

/** Opens the question and presses its act. */
async function retireThroughTheQuestion() {
  await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.retire }));
  await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: COPY.shared.verb.retire }));
}

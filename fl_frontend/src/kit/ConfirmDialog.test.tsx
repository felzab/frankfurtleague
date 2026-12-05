// @vitest-environment jsdom
import { useState } from "react";

import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { browserClientDouble } from "@/test-support/browserClientDouble";
import { renderUnderNext } from "@/test-support/nextContexts";

import { Button } from "./Button";
import { ConfirmDialog } from "./ConfirmDialog";
import { ActScope } from "./DialogOverlay";

import type { ActionAnswer } from "@/core/action";

const passkey = vi.hoisted(() => ({ prompt: vi.fn() }));

vi.mock("@/core/auth/browserClient", () => browserClientDouble(passkey.prompt));

const NAME = COPY.page.adminSpielorte;
const DONE: ActionAnswer = { ok: true, value: undefined };
/** The control beside the question's button, which its act leaves standing. */
const STAYS = COPY.shared.verb.create;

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

    expect(descriptionOf(screen.getByRole("alertdialog"))).toBe(COPY.kader.deregisterConsequence);
  });

  // The harm: a screen reader opening a question with facts and no consequence hears its title and not its facts.
  it("is described by its facts where it has no consequence", async () => {
    renderUnderNext(
      <ConfirmDialog
        question={{
          verb: "retire",
          subject: NAME,
          facts: [{ label: COPY.shared.emailAddress, value: { record: "Mia Muster" } }],
          tone: "danger",
        }}
        trigger={{ label: COPY.shared.verb.retire }}
        onConfirm={async () => DONE}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.retire }));

    expect(descriptionOf(screen.getByRole("alertdialog"))).toBe(`${COPY.shared.emailAddress}Mia Muster`);
  });
});

/** The text a dialog's `aria-describedby` names. */
function descriptionOf(dialog: HTMLElement) {
  const described = dialog.getAttribute("aria-describedby");
  return described === null ? null : document.getElementById(described)?.textContent;
}

// The harm: a keyboard or screen-reader user whose act removed the button they pressed starts again at the page's top.
describe("the focus once a question's act is done", () => {
  it("goes to the first control of the part around it where the act removed the question's button", async () => {
    renderUnderNext(<LeavingQuestion />);
    await retireThroughTheQuestion();

    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: STAYS })));
  });

  it("goes there too where a touched act removed the button after its question closed", async () => {
    const touch = Promise.withResolvers<{ data: null; error: null }>();
    onTestFinished(() => touch.resolve({ data: null, error: null }));
    passkey.prompt.mockImplementationOnce(() => touch.promise);
    renderUnderNext(<LeavingQuestion touch />);
    await retireThroughTheQuestion();
    // The question closed before the touch, so React Aria gave the focus back to the button, which still stands.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: COPY.shared.verb.retire })));

    await act(async () => touch.resolve({ data: null, error: null }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: STAYS })));
  });

  it("goes to the part around its own where a touched act took that part's last control", async () => {
    const touch = Promise.withResolvers<{ data: null; error: null }>();
    onTestFinished(() => touch.resolve({ data: null, error: null }));
    passkey.prompt.mockImplementationOnce(() => touch.promise);
    renderUnderNext(
      <LeavingQuestion
        touch
        inner
      />,
    );
    await retireThroughTheQuestion();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: COPY.shared.verb.retire })));

    await act(async () => touch.resolve({ data: null, error: null }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: STAYS })));
  });

  it("goes back to the question's button on „Zurück“", async () => {
    renderUnderNext(<LeavingQuestion />);
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.retire }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: COPY.shared.back }));

    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: COPY.shared.verb.retire })));
  });

  it("stays on the question's button as its act locks it", async () => {
    const { rerender } = renderUnderNext(<LeavingQuestion />);
    const button = screen.getByRole("button", { name: COPY.shared.verb.retire });
    act(() => button.focus());

    rerender(<LeavingQuestion locked />);
    expect(document.activeElement).toBe(button);
  });
});

/**
 * A retirement's question in a part holding one more control, the act taking the question's button away, or in an inner
 * part of its own, which keeps no control once it has.
 */
function LeavingQuestion({ touch = false, locked = false, inner = false }: { touch?: boolean; locked?: boolean; inner?: boolean }) {
  const [shown, setShown] = useState(true);
  const question = shown && (
    <ConfirmDialog
      question={{ verb: "retire", subject: NAME, consequence: COPY.kader.deregisterConsequence, tone: "danger" }}
      trigger={{ label: COPY.shared.verb.retire, ...(locked ? { locked: true } : {}) }}
      {...(touch ? { touch: true } : {})}
      onConfirm={async () => {
        setShown(false);
        return DONE;
      }}
    />
  );
  return (
    <ActScope>
      <Button
        variant="secondary"
        label={STAYS}
      />
      {inner ? (
        <ActScope>
          <div>{question}</div>
        </ActScope>
      ) : (
        question
      )}
    </ActScope>
  );
}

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

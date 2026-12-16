// @vitest-environment jsdom
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { ListQueryScope } from "@/kit/ListTable";
import { renderUnderNext } from "@/test-support/nextContexts";

import { admitRegistrierung, declineRegistrierung } from "./decideRegistrierung";
import { RegistrierungDialog } from "./RegistrierungDialog";
import { RegistrierungTable } from "./RegistrierungTable";

import type { Admission } from "./RegistrierungDialog";

vi.mock("./decideRegistrierung", () => ({
  admitRegistrierung: vi.fn(() => Promise.resolve({ ok: true, value: undefined })),
  declineRegistrierung: vi.fn(() => Promise.resolve({ ok: true, value: undefined })),
}));

const PIA = "cccccccccccccccccccccccc";
const KNOWN = "dddddddddddddddddddddddd";

const ASKS: Admission = { kind: "asks", spieler_id: KNOWN, name: "Pia Sandner" };

const drawn = (admission: Admission, isOpen = true) => (
  <RegistrierungDialog
    entry={{ decided: { registrierung_id: PIA }, name: "Pia Sander", facts: [], admission }}
    open={{ isOpen, onOpenChange: () => undefined }}
  />
);

function opened(admission: Admission) {
  renderUnderNext(drawn(admission));
  return within(screen.getByRole("dialog"));
}

const theOther = () => screen.getByRole("radio", { name: AREA_COPY.team.registrierung.otherPerson });

/** The dialog's own button, its last, after the part that declines the pupil. */
const actButton = () => within(screen.getByRole("dialog")).getAllByRole("button").at(-1) as HTMLElement;

afterEach(() => {
  vi.clearAllMocks();
});

// Each press posts the ids the page bound when it drew the row; a slip sends a decision for a pupil nobody pressed,
// which the backend admits as readily, and the list only shows the wrong row gone.
describe("a registration's dialog", () => {
  it("admits its own registration, into the person its entry names", async () => {
    await userEvent.click(opened({ kind: "once", spieler_id: KNOWN }).getByRole("button", { name: COPY.shared.verb.admit }));

    await waitFor(() => expect(vi.mocked(admitRegistrierung).mock.calls).toStrictEqual([[{ registrierung_id: PIA, spieler_id: KNOWN }]]));
  });

  it("declines its own registration once asked, naming its pupil in the question", async () => {
    const dialog = opened({ kind: "once", spieler_id: null });
    await userEvent.click(dialog.getByRole("button", { name: COPY.shared.verb.decline }));
    const question = within(await screen.findByRole("alertdialog"));
    expect(question.getByText("Pia Sander")).toBeTruthy();
    await userEvent.click(question.getByRole("button", { name: COPY.shared.verb.decline }));

    await waitFor(() => expect(vi.mocked(declineRegistrierung).mock.calls).toStrictEqual([[{ registrierung_id: PIA, reason: null }]]));
    expect(admitRegistrierung).not.toHaveBeenCalled();
  });

  // A person registering at another's address would be written over that one's record by an answer nobody gave.
  it("asks the same-person question with no answer chosen, and sends nothing until one is", async () => {
    const dialog = opened(ASKS);
    const admit = dialog.getByRole("button", { name: COPY.shared.verb.admit });
    await userEvent.click(admit);
    expect(dialog.getByText(COPY.shared.field.required)).toBeTruthy();
    expect(admitRegistrierung).not.toHaveBeenCalled();

    await userEvent.click(dialog.getByRole("radio", { name: AREA_COPY.team.registrierung.admitAs }));
    await userEvent.click(admit);

    await waitFor(() => expect(vi.mocked(admitRegistrierung).mock.calls).toStrictEqual([[{ registrierung_id: PIA, spieler_id: KNOWN }]]));
  });

  it("answers the same-person question: the other person's answer declines the registration as another person, its button saying so", async () => {
    opened(ASKS);
    await userEvent.click(theOther());
    expect(actButton().textContent).toBe(COPY.shared.verb.decline);
    await userEvent.click(actButton());

    await waitFor(() =>
      expect(vi.mocked(declineRegistrierung).mock.calls).toStrictEqual([[{ registrierung_id: PIA, reason: "other_person" }]]),
    );
    expect(admitRegistrierung).not.toHaveBeenCalled();
  });

  // One dialog serves every row, so an answer left behind by „Zurück“ would stand chosen for the next pupil.
  it("asks again at each opening", async () => {
    const { rerender } = renderUnderNext(drawn(ASKS));
    await userEvent.click(theOther());

    rerender(drawn(ASKS, false));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    rerender(drawn(ASKS));

    expect(actButton().textContent).toBe(COPY.shared.verb.admit);
    expect((theOther() as HTMLInputElement).checked).toBe(false);
  });

  // An admission may land though its answer failed: the list read again lacks the pupil, and the failure line invites a
  // second press, which would act on a pupil nobody opened.
  it("closes once its row has left the list, its own pupil standing in it until it is gone", async () => {
    vi.mocked(admitRegistrierung).mockResolvedValueOnce({ ok: false, reason: COPY.shared.failure.unexpected });
    const listed = (...names: string[]) => (
      <ListQueryScope>
        <RegistrierungTable
          head={{ nameLabel: COPY.shared.name, columns: [] }}
          rows={names.map((name) => ({
            id: name,
            name: { record: name },
            cells: {},
            entry: { decided: { registrierung_id: name }, name, facts: [], admission: { kind: "once", spieler_id: null } },
          }))}
          empty={{ kind: "clear" }}
        />
      </ListQueryScope>
    );
    const { rerender } = renderUnderNext(listed("Ben Bauer", "Pia Sander"));
    await userEvent.click(screen.getByRole("button", { name: "Pia Sander" }));
    await userEvent.click(actButton());
    await screen.findByText(COPY.shared.failure.unexpected);

    // jsdom runs no transition, so the dialog's fade is one this case ends.
    const faded = Promise.withResolvers<Animation>();
    const fade: Partial<Animation> = { playState: "running", finished: faded.promise };
    const fading = vi.spyOn(Element.prototype, "getAnimations").mockReturnValue([fade as Animation]);
    onTestFinished(() => fading.mockRestore());
    rerender(listed("Ben Bauer"));
    expect(screen.getByRole("dialog").textContent).toContain("Pia Sander");
    await act(async () => faded.resolve(fade as Animation));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

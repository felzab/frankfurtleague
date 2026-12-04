// @vitest-environment jsdom
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { acceptBewerbung } from "@/features/bewerbungen/acceptBewerbung";
import { renderUnderNext } from "@/test-support/nextContexts";

import { BulkAccept } from "./BulkAccept";

import type { FLBewerbungListRow } from "@/core/generated/client/types";
import type { NextContexts } from "@/test-support/nextContexts";

const ADDRESS = "/admin/saisons/2027/bewerbungen/bulk";

vi.mock("@/features/bewerbungen/acceptBewerbung", () => ({ acceptBewerbung: vi.fn() }));
/** Next's navigation at the page, its search as the steps leave it at each render. */
const atThePage = (): NextContexts => ({ pathname: ADDRESS, search: window.location.search });

const row = (id: string, name: string, duplicate = false) =>
  ({
    id,
    name,
    duplicate,
    version: 1,
    shorthand: "ABC",
    submitted_at: "2026-11-01",
    stufengroesse: 100,
    expected_kader: 16,
    wunschfarbe: "rot",
    wunschgegner: null,
    people: 1,
    status: "submitted",
    seats_confirmed: 3,
  }) as FLBewerbungListRow;

const run = (rows = [row("a", "Goethe-Gymnasium"), row("b", "Schiller-Schule")]) => (
  <BulkAccept
    saison="2027"
    rows={rows}
    gruppen={[{ gruppe: "A", free: 4 }]}
    taken={[]}
    rules={{}}
  />
);

beforeEach(() => {
  window.history.replaceState(null, "", ADDRESS);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

// Every row of a „Stand“ column states a value, and a row the run has not written yet has no outcome to draw it from:
// nothing but this case reads that cell before the run's one confirm. A Dublette left unmarked there is accepted by the
// run's own order, where the administrator is to choose between the two.
describe("the check page's „Stand“ column", () => {
  it("states each application's standing before the run writes it, a Dublette marked as the list marks it", async () => {
    const dublette = () => run([row("a", "Goethe-Gymnasium"), row("b", "Schiller-Schule", true)]);
    const { rerender } = renderUnderNext(dublette(), atThePage);
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.next }));
    rerender(dublette());
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.next }));
    rerender(dublette());

    const rowOf = (school: string) => screen.getByText(school).closest("tr") as HTMLElement;
    expect(within(rowOf("Goethe-Gymnasium")).queryAllByText(ADMIN_COPY.bewerbung.complete)).not.toHaveLength(0);
    expect(within(rowOf("Schiller-Schule")).queryAllByText(ADMIN_COPY.bewerbung.teamDouble)).not.toHaveLength(0);
  });
});

// The harm: a card reopened from its refused row without the fault on its box, so nothing says which box to change.
// And the acceptance refuses a Kürzel box posted empty, so a run posting one for every known club would enter none.
describe("a card reopened for its refusal", () => {
  it("stands with the fault on its box, the run having posted no Kürzel for a known club", async () => {
    vi.mocked(acceptBewerbung)
      .mockResolvedValueOnce({ ok: false, fieldErrors: { trikot_farbe: COPY.shared.field.taken } })
      .mockResolvedValueOnce({ ok: true, value: undefined });
    const { rerender } = renderUnderNext(run(), atThePage);
    for (const _card of ["a", "b"]) {
      await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.next }));
      rerender(run());
    }
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.withObject(ADMIN_COPY.bewerbung.count(2), "accept") }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: COPY.shared.verb.accept }));
    await waitFor(() => expect(acceptBewerbung).toHaveBeenCalledTimes(2));
    expect(vi.mocked(acceptBewerbung).mock.calls.map(([form]) => (form as FormData).has("shorthand"))).toStrictEqual([false, false]);

    await userEvent.click(await screen.findByRole("button", { name: "Goethe-Gymnasium" }));
    rerender(run());

    expect(await screen.findByText(COPY.shared.field.taken)).toBeTruthy();
  });
});

/** The run inside a page's `main`, beside a control that stands through every step, as the rail's fold does. */
const page = () => (
  <main>
    <button type="button">{COPY.shared.back}</button>
    {run()}
  </main>
);

// The harm: the done card takes the check page's place and the confirm's button leaves with it, so the focus falls to
// the page's body, and a keyboard or screen-reader user gets no word of the outcome.
describe("the run's done card", () => {
  it("takes the focus at its title, and keeps it once the leaving question has looked for a place", async () => {
    vi.mocked(acceptBewerbung).mockResolvedValueOnce({ ok: true, value: undefined }).mockResolvedValueOnce({ ok: true, value: undefined });
    const { rerender } = renderUnderNext(page(), atThePage);
    for (const _card of ["a", "b"]) {
      await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.next }));
      rerender(page());
    }
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.withObject(ADMIN_COPY.bewerbung.count(2), "accept") }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: COPY.shared.verb.accept }));

    const title = await screen.findByRole("heading", { name: ADMIN_COPY.bewerbung.acceptedCount(2) });
    // The question's focus scope looks for a place a frame after it leaves.
    await act(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(document.activeElement).toBe(title);
  });
});

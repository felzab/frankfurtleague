// @vitest-environment jsdom
import { act, getDefaultNormalizer, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { renderUnderNext } from "@/test-support/nextContexts";

import { RailFrame } from "./RailFrame";
import { TextField } from "./TextField";
import { useEditor } from "./useEditor";
import { WholePages } from "./WholePage";

// Next's link, whose press calls `onNavigate` and navigates nowhere.
vi.mock("next/link");

const { name: NAME } = COPY.shared;
const { postcode: POSTCODE } = COPY.shared.address;

/** An editor's page on a stored Spielort, each of its two boxes a field of the draft. */
function Draft() {
  const { draft, set } = useEditor({ id: "ort-1", version: 1, values: { name: "Riedberg", postcode: "60438" } }, async () => ({
    ok: true,
    value: 2,
  }));
  return (
    <>
      <TextField
        label={NAME}
        name="name"
        kind="text"
        value={draft.name}
        onChange={(name) => set("name", name)}
      />
      <TextField
        label={POSTCODE}
        name="postcode"
        kind="text"
        value={draft.postcode}
        onChange={(postcode) => set("postcode", postcode)}
      />
    </>
  );
}

/** The rail frame of a one-entry area around the draft, its entry leading to the Spielorte. */
async function renderFrame() {
  const push = vi.fn();
  await act(async () =>
    renderUnderNext(
      <WholePages>
        <RailFrame
          groups={[{ entries: [{ id: "spielorte", label: COPY.page.adminSpielorte, href: "/admin/spielorte", icon: "search" }] }]}
          bar={["spielorte"]}
          foot={{ kind: "signIn", href: "/signin" }}>
          <Draft />
        </RailFrame>
      </WholePages>,
      {
        router: {
          back: () => undefined,
          forward: () => undefined,
          refresh: () => undefined,
          push,
          replace: push,
          prefetch: () => undefined,
          bfcacheId: "",
        },
        pathname: "/admin/vereine",
        params: {},
      },
    ),
  );
  // The rail's entry, which a desktop presses; the phone bar's place is the same link.
  const [entry] = screen.getAllByRole("link", { name: COPY.page.adminSpielorte });
  if (entry === undefined) throw new Error("the rail draws no entry");
  return { push, entry };
}

// The harm: on a desktop an editor's unsaved input is lost without a question when the person presses a rail entry,
// the season button or the account menu, each a link of the kit, and nothing on the page says it was ever there.
describe("a link out of an editor", () => {
  it("asks before it drops the editor's unsaved changes, and leaves only once the person discards them", async () => {
    const { push, entry } = await renderFrame();
    await userEvent.type(screen.getByRole("textbox", { name: NAME }), " Nord");
    await userEvent.type(screen.getByRole("textbox", { name: POSTCODE }), "1");

    await userEvent.click(entry);
    const question = await screen.findByRole("alertdialog");
    within(question).getByText(COPY.template.changesLost(2), { normalizer: getDefaultNormalizer({ collapseWhitespace: false }) });
    expect(push).not.toHaveBeenCalled();

    await userEvent.click(within(question).getByRole("button", { name: COPY.shared.verb.discard }));
    expect(push).toHaveBeenCalledWith("/admin/spielorte", { scroll: true });

    // The draft is gone with the discard, so the next press asks nothing.
    await userEvent.click(entry);
    expect(push).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("leaves at once where nothing is unsaved", async () => {
    const { push, entry } = await renderFrame();

    await userEvent.click(entry);

    expect(push).toHaveBeenCalledWith("/admin/spielorte", { scroll: true });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

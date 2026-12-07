// @vitest-environment jsdom
import { Activity, useState } from "react";

import { act, getDefaultNormalizer, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { browserClientDouble } from "@/test-support/browserClientDouble";
import { renderUnderNext } from "@/test-support/nextContexts";

import { Button } from "./Button";
import { Dialog, RouteDialog, RouteDialogBody } from "./Dialog";
import { ActScope } from "./DialogOverlay";
import { EditorPage } from "./EditorPage";
import { TextField } from "./TextField";
import { ToastRegion } from "./Toast";
import { useEditor } from "./useEditor";

import type { ActionAnswer, DryRunAction } from "@/core/action";
import type { Copy } from "@/core/copy";
import type { ReactElement } from "react";
import type { EditorSave } from "./useEditor";

const passkey = vi.hoisted(() => ({ prompt: vi.fn() }));

vi.mock("@/core/auth/browserClient", () => browserClientDouble(passkey.prompt));

type Spielort = { name: string };

const NAME = COPY.page.adminSpielorte;
const INPUT = COPY.page.spiele;
const DONE: ActionAnswer = { ok: true, value: undefined };

function CreateDialog({ create, locked }: { create: (formData: FormData) => Promise<ActionAnswer>; locked?: Copy }) {
  return (
    <Dialog
      rules={{}}
      title={NAME}
      act={{ verb: "create", object: NAME }}
      run={create}
      locked={locked}
      trigger={{ label: COPY.shared.verb.create }}>
      <TextField
        label={INPUT}
        name="created"
        kind="text"
      />
    </Dialog>
  );
}

function EditorHoldingDialog({
  save,
  create,
}: {
  save: (change: EditorSave<Spielort>) => Promise<ActionAnswer<number>>;
  create: (formData: FormData) => Promise<ActionAnswer>;
}) {
  const editor = useEditor({ id: "ort-1", version: 1, values: { name: "Riedberg" } }, save);
  return (
    <EditorPage
      rules={{}}
      title={{ record: "Riedberg" }}
      editor={editor}
      sections={[
        {
          id: "ort",
          title: NAME,
          fields: (
            <>
              <TextField
                label={NAME}
                name="name"
                kind="text"
                value={editor.draft.name}
                onChange={(name) => editor.set("name", name)}
              />
              <CreateDialog create={create} />
            </>
          ),
        },
      ]}
    />
  );
}

/** Opens the dialog, types into its one field and presses its act. */
async function createThroughTheDialog() {
  await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.create }));
  await userEvent.type(screen.getByRole("textbox", { name: INPUT }), "Sportpark Nord");
  await userEvent.click(screen.getByRole("button", { name: COPY.shared.withObject(NAME, "create") }));
}

/** A control opening its dialog through an open state of its own, a plain one. */
function HeldDialog() {
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        label={COPY.shared.verb.create}
        onPress={() => setOpen(true)}
      />
      <Dialog
        rules={{}}
        title={NAME}
        act={{ verb: "create", object: NAME }}
        run={async () => DONE}
        open={{ isOpen, onOpenChange: setOpen }}>
        <TextField
          label={INPUT}
          name="created"
          kind="text"
        />
      </Dialog>
    </>
  );
}

/**
 * Opens the dialog a page holds by its one button, then leaves the page and comes back: Next keeps a departed page
 * in a hidden `Activity`, its state with it, and shows it again on the way back.
 */
async function leaveAndReturnWithOpen(Page: () => ReactElement) {
  const { rerender } = renderUnderNext(
    <Activity mode="visible">
      <Page />
    </Activity>,
  );
  await userEvent.click(screen.getByRole("button"));
  expect(screen.getByRole("dialog")).toBeTruthy();
  for (const mode of ["hidden", "visible"] as const)
    await act(async () =>
      rerender(
        <Activity mode={mode}>
          <Page />
        </Activity>,
      ),
    );
}

// The harm: an act the record cannot take, such as an unconfirmed pupil's admission, sent anyway and refused.
describe("a dialog's locked act", () => {
  it("sends nothing on a press", async () => {
    const create = vi.fn(async () => DONE);
    const reason = COPY.shared.failure.stale;
    renderUnderNext(
      <CreateDialog
        create={create}
        locked={reason}
      />,
    );

    await createThroughTheDialog();

    expect(create).not.toHaveBeenCalled();
  });

  // The harm: a create locked on its button opens its form, so the person fills in what the lock withholds.
  it("opens nothing on a press of its locked button", async () => {
    renderUnderNext(
      <Dialog
        rules={{}}
        title={NAME}
        act={{ verb: "create", object: NAME }}
        run={async () => DONE}
        trigger={{ label: COPY.shared.verb.create, locked: COPY.shared.failure.stale }}>
        <TextField
          label={INPUT}
          name="created"
          kind="text"
        />
      </Dialog>,
    );

    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.create }));

    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the kit's dialog", () => {
  // The harm: Enter pressed again in the dialog's one field while its act runs sends the act a second time, a busy
  // submit button standing as a plain button.
  it("sends its act once while it runs, however often Enter is pressed in its one field", async () => {
    const reason = COPY.shared.failure.stale;
    const answer = Promise.withResolvers<ActionAnswer>();
    onTestFinished(() => answer.resolve(DONE));
    const create = vi.fn((_formData: FormData) => answer.promise);
    renderUnderNext(<CreateDialog create={create} />);
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.create }));
    await userEvent.type(screen.getByRole("textbox", { name: INPUT }), "Sportpark Nord{Enter}");
    await waitFor(() => expect(create).toHaveBeenCalledOnce());

    await userEvent.keyboard("{Enter}");
    // Refused, so the dialog stands, as a second send would have found it.
    await act(async () => answer.resolve({ ok: false, reason }));

    await within(screen.getByRole("dialog")).findByText(reason);
    expect(create).toHaveBeenCalledOnce();
  });

  it("opened inside an editor's section, runs its own act and never the editor's save", async () => {
    const save = vi.fn(async (): Promise<ActionAnswer<number>> => ({ ok: true, value: 2 }));
    const create = vi.fn(async (_formData: FormData): Promise<ActionAnswer> => DONE);
    renderUnderNext(
      <EditorHoldingDialog
        save={save}
        create={create}
      />,
    );

    await userEvent.type(screen.getByRole("textbox", { name: NAME }), " Nord");
    await createThroughTheDialog();

    await waitFor(() => expect(create).toHaveBeenCalledOnce());
    expect(save).not.toHaveBeenCalled();
    // The editor's draft stands, waiting for its own save.
    expect(screen.getByText(COPY.template.changesPending(1), { normalizer: getDefaultNormalizer({ collapseWhitespace: false }) })).toBeTruthy();
  });

  // The harm: a dialog closing in silence, so the person never learns the act ran, nor that the write moved more than
  // the dialog asked, such as other fixtures, which only its note says.
  it("closes on a done act and says it in a toast, its note where it brings one, else its verb's done word", async () => {
    const note = COPY.aufstellung.lockedLine;
    const create = vi
      .fn<(formData: FormData) => Promise<ActionAnswer>>()
      .mockResolvedValueOnce({ ok: true, value: undefined, note })
      .mockResolvedValueOnce(DONE);
    renderUnderNext(
      <>
        <CreateDialog create={create} />
        <ToastRegion frame="rail" />
      </>,
    );
    // The toast queue is the module's own: an earlier case's done act left its toast in it, with no region to close it.
    for (const close of screen.queryAllByRole("button", { name: COPY.shared.close })) act(() => close.click());

    await createThroughTheDialog();
    await screen.findByRole("alertdialog", { name: note });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await createThroughTheDialog();
    await screen.findByRole("alertdialog", { name: COPY.shared.toast.done.create });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  // The harm: a dialog left while its act runs takes the answer with it, and a partly done act's note reaches nobody.
  it("stays open while its act runs, however it is asked to close, and shows the answer", async () => {
    const answer = Promise.withResolvers<ActionAnswer>();
    onTestFinished(() => answer.resolve(DONE));
    renderUnderNext(<CreateDialog create={() => answer.promise} />);
    await createThroughTheDialog();
    const back = screen.getByRole<HTMLButtonElement>("button", { name: COPY.shared.back });

    await userEvent.keyboard("{Escape}");
    await userEvent.click(back);
    expect(screen.getByRole("dialog")).toBeTruthy();

    await act(async () => answer.resolve({ ok: false, reason: COPY.shared.failure.stale }));
    await screen.findByText(COPY.shared.failure.stale);
    // Escape reaches it again, and asks about the input still typed.
    await userEvent.keyboard("{Escape}");
    await screen.findByRole("alertdialog");
  });

  // The harm: a stray Escape drops what was typed into a dialog, such as a seat's details, with no way to get it back.
  it("asks before Escape drops its typed input, and closes once the person discards it", async () => {
    renderUnderNext(<CreateDialog create={async () => DONE} />);
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.create }));
    await userEvent.type(screen.getByRole("textbox", { name: INPUT }), "Sportpark Nord");

    await userEvent.keyboard("{Escape}");
    const question = await screen.findByRole("alertdialog");
    within(question).getByText(COPY.template.changesLost(1), { normalizer: getDefaultNormalizer({ collapseWhitespace: false }) });

    await userEvent.click(within(question).getByRole("button", { name: COPY.shared.verb.discard }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  // The harm: a refused create closing its dialog, the refusal shown nowhere.
  it("stays open on a refused act, showing the field's message", async () => {
    renderUnderNext(<CreateDialog create={async () => ({ ok: false, fieldErrors: { created: COPY.shared.field.taken } })} />);

    await createThroughTheDialog();

    await waitFor(() => expect(screen.getByText(COPY.shared.field.taken)).toBeTruthy());
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it.each([
    ["opened by its own trigger", () => <CreateDialog create={async () => DONE} />],
    ["opened by a control holding its open state in a plain one", HeldDialog],
  ])("closes once Next hides its page, %s", async (_opening, Page) => {
    await leaveAndReturnWithOpen(Page);

    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

const SAVE = COPY.shared.verb.save;
const END = COPY.shared.verb.deregister;

/** A small record's dialog: its one field and its save, and under the field the act that ends the record. */
function RecordDialog({ save, end }: { save: (formData: FormData) => Promise<ActionAnswer>; end: () => Promise<ActionAnswer> }) {
  return (
    <Dialog
      rules={{}}
      title={NAME}
      act={{ verb: "save" }}
      run={save}
      danger={{
        name: COPY.shared.withObject(NAME, "deregister"),
        confirm: { verb: "deregister", subject: NAME, consequence: COPY.kader.deregisterConsequence, tone: "danger", onConfirm: end },
      }}
      trigger={{ label: COPY.shared.verb.edit }}>
      <TextField
        label={INPUT}
        name="created"
        kind="text"
      />
    </Dialog>
  );
}

/** Opens the record's dialog and, from its danger row, the question. */
async function askToEnd() {
  await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.edit }));
  await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: END }));
  return screen.findByRole("alertdialog");
}

describe("a dialog's danger row", () => {
  // The harm: the record saved and ended at once, each write on the version the other moves past.
  it("closes its act while the dialog's own runs, and the dialog's own while its question stands", async () => {
    const saved = Promise.withResolvers<ActionAnswer>();
    onTestFinished(() => saved.resolve(DONE));
    renderUnderNext(
      <RecordDialog
        save={() => saved.promise}
        end={async () => DONE}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.edit }));
    const dialog = screen.getByRole("dialog");

    await userEvent.click(within(dialog).getByRole("button", { name: SAVE }));
    await waitFor(() => expect(within(dialog).getByRole("button", { name: END }).hasAttribute("disabled")).toBe(true));

    await act(async () => saved.resolve({ ok: false, reason: COPY.shared.failure.stale }));
    await userEvent.click(within(dialog).getByRole("button", { name: END }));
    await screen.findByRole("alertdialog");
    // The question is a modal over the dialog: React Aria takes everything under it out of reach, the save with it.
    expect(screen.queryByRole("button", { name: SAVE })).toBeNull();
  });

  // The harm: a refused „Austragen“ closing its question, or the dialog under it, its reason shown nowhere.
  it("keeps a refused act's reason in its question, the dialog standing under it", async () => {
    const reason = COPY.shared.failure.stale;
    renderUnderNext(
      <RecordDialog
        save={async () => DONE}
        end={async () => ({ ok: false, reason })}
      />,
    );
    const question = await askToEnd();
    await userEvent.click(within(question).getByRole("button", { name: END }));

    await within(question).findByText(reason);
    expect(screen.getByRole("dialog", { hidden: true })).toBeTruthy();
  });
});

/**
 * A page holding the control a match's route opens from, over which the route's dialog opens while that control holds
 * focus, and which Back hides again: Next hides a departed route in an `Activity` rather than unmounting it.
 */
function PageUnderRoute({ route }: { route: "none" | "open" | "hidden" }) {
  return (
    <>
      <Button
        icon="search"
        label={INPUT}
      />
      <Activity mode={route === "hidden" ? "hidden" : "visible"}>
        {route !== "none" && (
          <RouteDialog>
            <RouteDialogBody
              title={NAME}
              act={
                <Button
                  variant="primary"
                  label={COPY.shared.close}
                />
              }>
              {NAME}
            </RouteDialogBody>
          </RouteDialog>
        )}
      </Activity>
    </>
  );
}

// The harm: a keyboard reader closing a match's pop-up loses their place in the Spielplan, focus fallen to the page.
describe("a route's dialog", () => {
  it("gives focus back to what opened it once its route is hidden", async () => {
    const { rerender } = renderUnderNext(<PageUnderRoute route="none" />);
    const opener = screen.getByRole("button", { name: INPUT });
    act(() => opener.focus());
    await act(async () => rerender(<PageUnderRoute route="open" />));
    await waitFor(() => expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true));

    await act(async () => rerender(<PageUnderRoute route="hidden" />));

    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});

// The harm: a keyboard or screen-reader user whose act removed the button they pressed starts again at the page's top.
describe("the focus once a dialog's act is done", () => {
  it("goes to the first control of the part around it where the act removed the dialog's button", async () => {
    renderUnderNext(<LeavingDialog />);
    await createThroughTheDialog();

    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: STAYS })));
  });

  it("goes there too where a touched act removed the button after its dialog closed", async () => {
    const touch = Promise.withResolvers<{ data: null; error: null }>();
    onTestFinished(() => touch.resolve({ data: null, error: null }));
    passkey.prompt.mockImplementationOnce(() => touch.promise);
    renderUnderNext(<LeavingDialog touch />);
    await createThroughTheDialog();
    // The dialog closed once its dry run passed, so React Aria gave the focus back to the button, which still stands.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: COPY.shared.verb.create })));

    await act(async () => touch.resolve({ data: null, error: null }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: STAYS })));
  });

  it("stays on the dialog's button as its act locks it", async () => {
    const { rerender } = renderUnderNext(<LeavingDialog />);
    const button = screen.getByRole("button", { name: COPY.shared.verb.create });
    act(() => button.focus());

    rerender(<LeavingDialog locked />);
    expect(document.activeElement).toBe(button);
  });
});

// The harm: a ban of a club's contact person asks the passkey with the club never named, or can never be confirmed, or
// the club stands named beside another address.
describe("a touched act its dry run holds back", () => {
  it("shows what it would set off until an input changes and asks no passkey, which the next press of the same button does", async () => {
    passkey.prompt.mockReset().mockResolvedValue({ data: null, error: null });
    const asked = COPY.shared.failure.stale;
    const run = vi.fn(async (formData: FormData, dryRun?: boolean): Promise<ActionAnswer> =>
      dryRun === true && formData.get("confirm") !== "adler" ? { ok: false, ask: { subject: asked, confirm: "adler" } } : DONE,
    );
    renderUnderNext(
      <Dialog
        rules={{}}
        title={NAME}
        act={{ verb: "create", object: NAME }}
        // The mark is the type's alone, which only the action builder gives a server action.
        run={run as unknown as DryRunAction<FormData>}
        touch={{ holder: "anna@example.com" }}
        trigger={{ label: COPY.shared.verb.create }}>
        <TextField
          label={INPUT}
          name="created"
          kind="text"
        />
      </Dialog>,
    );

    await createThroughTheDialog();
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByText(asked);
    const confirm = within(dialog).getByRole("button", { name: COPY.shared.withObject(NAME, "create") });

    // Asked afresh about the changed input, the earlier question's token gone with it.
    await userEvent.type(within(dialog).getByRole("textbox", { name: INPUT }), "!");
    expect(within(dialog).queryByText(asked)).toBeNull();
    await userEvent.click(confirm);
    await within(dialog).findByText(asked);
    expect(passkey.prompt).not.toHaveBeenCalled();

    await userEvent.click(confirm);
    await waitFor(() => expect(passkey.prompt).toHaveBeenCalledOnce());
    expect(screen.queryByRole("dialog")).toBeNull();
    // Its dry run three times, then the write itself.
    await waitFor(() => expect(run.mock.calls.map(([, dryRun]) => dryRun)).toStrictEqual([true, true, true, undefined]));
  });
});

/** The control beside the dialog's button, which its act leaves standing. */
const STAYS = COPY.shared.verb.retire;

/** A creation's dialog in a part holding one more control, the act taking the dialog's button away. */
function LeavingDialog({ touch = false, locked = false }: { touch?: boolean; locked?: boolean }) {
  const [shown, setShown] = useState(true);
  const run = async (_formData: FormData, dryRun?: boolean): Promise<ActionAnswer> => {
    if (dryRun !== true) setShown(false);
    return DONE;
  };
  const trigger = { label: COPY.shared.verb.create, ...(locked ? { locked: true as const } : {}) };
  const form = { rules: {}, title: NAME, act: { verb: "create", object: NAME } as const, trigger };
  const field = (
    <TextField
      label={INPUT}
      name="created"
      kind="text"
    />
  );
  return (
    <ActScope>
      <Button
        variant="secondary"
        label={STAYS}
      />
      {shown &&
        (touch ? (
          <Dialog
            {...form}
            // The mark is the type's alone, which only the action builder gives a server action.
            run={run as DryRunAction<FormData>}
            touch={{ holder: "anna@example.com" }}>
            {field}
          </Dialog>
        ) : (
          <Dialog
            {...form}
            run={run}>
            {field}
          </Dialog>
        ))}
    </ActScope>
  );
}

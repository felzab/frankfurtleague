// @vitest-environment jsdom
import { useState } from "react";

import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { browserClientDouble } from "@/test-support/browserClientDouble";
import { renderUnderNext } from "@/test-support/nextContexts";

import { EditorPage } from "./EditorPage";
import { SectionAct } from "./SectionAct";
import { TextField } from "./TextField";
import { useEditor } from "./useEditor";

import type { ActionAnswer } from "@/core/action";
import type { NextContexts } from "@/test-support/nextContexts";
import type { ConfirmQuestion } from "./ConfirmDialog";
import type { EditorSave } from "./useEditor";

const prompt = vi.hoisted(() => vi.fn());

vi.mock("@/core/auth/browserClient", () => browserClientDouble(prompt));

type Spielort = { name: string };

const NAME = COPY.page.adminSpielorte;
const DONE: ActionAnswer = { ok: true, value: undefined };

const AT_ADDRESS: NextContexts = { pathname: "/admin/spielorte/ort-1", params: { spielort: "ort-1" } };

function SpielortEditor({
  save,
  stored,
}: {
  save: (change: EditorSave<Spielort>) => Promise<ActionAnswer<number>>;
  /** The record as the page serves it, read again after a save as the page's refresh does. */
  stored: { version: number; name: string };
}) {
  const editor = useEditor({ id: "ort-1", version: stored.version, values: { name: stored.name } }, save);
  return (
    <EditorPage
      rules={{ "changes.name": { required: true } }}
      title={{ record: "Riedberg" }}
      editor={editor}
      sections={[
        {
          id: "ort",
          title: NAME,
          fields: (
            <TextField
              label={NAME}
              name="name"
              kind="text"
              value={editor.draft.name}
              onChange={(name) => editor.set("name", name)}
            />
          ),
        },
      ]}
    />
  );
}

/** The editor on a page that serves its record afresh once a save has stored it, as the page's refresh does. */
function Served({ save }: { save: (change: EditorSave<Spielort>) => Promise<ActionAnswer<number>> }) {
  const [stored, setStored] = useState({ version: 1, name: "Riedberg" });
  return (
    <SpielortEditor
      stored={stored}
      save={async (change) => {
        const answer = await save(change);
        if (answer.ok) setStored({ version: answer.value, name: change.changes.name ?? stored.name });
        return answer;
      }}
    />
  );
}

describe("the editor template's save", () => {
  // The harm: the bar's own dialog, closing after its act, calls the decline too, so a question dropped or confirmed
  // wrongly leaves a save that never completes, the bar counting the changes and saying nothing.
  it("asks the question a held-back save answers, and sends it again with its token once confirmed", async () => {
    const consequence = COPY.spielplan.elfmeterschiessenMissing;
    const save = vi
      .fn<(change: EditorSave<Spielort>) => Promise<ActionAnswer<number>>>()
      .mockResolvedValueOnce({ ok: false, ask: { subject: COPY.spielplan.ergebnis, consequence, confirm: "5" } })
      .mockResolvedValueOnce({ ok: true, value: 2 });
    renderUnderNext(<Served save={save} />, AT_ADDRESS);

    await userEvent.type(screen.getByRole("textbox"), " Nord");
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.save }));

    const question = await screen.findByRole("alertdialog");
    expect(within(question).getByText(consequence)).toBeTruthy();
    await userEvent.click(within(question).getByRole("button", { name: COPY.shared.verb.save }));

    await waitFor(() => expect(save).toHaveBeenLastCalledWith({ id: "ort-1", version: 1, changes: { name: "Riedberg Nord" }, confirm: "5" }));
    expect(save).toHaveBeenCalledTimes(2);
    expect(await screen.findByText(COPY.shared.saved)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });
});

const saved = async (): Promise<ActionAnswer<number>> => ({ ok: true, value: 2 });

/** An editor holding an act of its own in a section and one in its danger box, each writing the record. */
function ActingEditor({ act }: { act: () => Promise<ActionAnswer> }) {
  const editor = useEditor({ id: "ort-1", version: 1, values: { name: "Riedberg" } }, saved);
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
              <SectionAct acts={[{ act: { verb: "create", object: COPY.page.spielplan }, run: act }]} />
            </>
          ),
        },
      ]}
      danger={{
        title: COPY.kader.fromKader,
        acts: [
          {
            name: COPY.shared.withObject(COPY.kader.fromKader, "deregister"),
            consequence: COPY.kader.deregisterConsequence,
            confirm: {
              verb: "deregister",
              subject: COPY.kader.fromKader,
              consequence: COPY.kader.deregisterConsequence,
              tone: "danger",
              onConfirm: act,
            },
          },
        ],
      }}
    />
  );
}

/** An editor whose danger box holds one act, which takes the box away with its button once done. */
function LeavingEditor({ touch }: { touch: boolean }) {
  const editor = useEditor({ id: "ort-1", version: 1, values: { name: "Riedberg" } }, saved);
  const [shown, setShown] = useState(true);
  const confirm: ConfirmQuestion = {
    verb: "deregister",
    subject: COPY.kader.fromKader,
    tone: "danger",
    onConfirm: async () => {
      setShown(false);
      return DONE;
    },
    ...(touch ? { touch: true } : {}),
  };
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
            <TextField
              label={NAME}
              name="name"
              kind="text"
              value={editor.draft.name}
              onChange={(name) => editor.set("name", name)}
            />
          ),
        },
      ]}
      danger={{
        title: COPY.kader.fromKader,
        acts: shown ? [{ name: COPY.shared.withObject(COPY.kader.fromKader, "deregister"), confirm }] : [],
      }}
    />
  );
}

// The harm: a keyboard user whose act took its part away with its button starts again at the page's top.
describe("the focus once an editor's act takes its own part away", () => {
  const deregister = async () => {
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.deregister }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: COPY.shared.verb.deregister }));
  };

  it("lands on the editor's first control", async () => {
    renderUnderNext(<LeavingEditor touch={false} />, AT_ADDRESS);
    await deregister();

    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("textbox")));
  });

  it("lands there too where the act was touched after its question closed", async () => {
    const passkey = Promise.withResolvers<{ data: null; error: null }>();
    onTestFinished(() => passkey.resolve({ data: null, error: null }));
    prompt.mockImplementationOnce(() => passkey.promise);
    renderUnderNext(<LeavingEditor touch />, AT_ADDRESS);
    await deregister();
    // The question closed before the touch, so React Aria gave the focus back to its button, which still stands.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: COPY.shared.verb.deregister })));

    await act(async () => passkey.resolve({ data: null, error: null }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("textbox")));
  });
});

// An act raises the record's version and runs on the stored values: pressed under a draft, it would act on values the
// boxes show changed, and the draft's save would then be refused as stale.
describe("an editor's own acts", () => {
  it.each([COPY.shared.withObject(COPY.page.spielplan, "create"), COPY.shared.verb.deregister])(
    "answer a press with the draft's reason while it holds a change, asking nothing and running nothing: %s",
    async (name) => {
      const act = vi.fn();
      renderUnderNext(<ActingEditor act={act} />, AT_ADDRESS);

      await userEvent.type(screen.getByRole("textbox"), " Nord");
      await userEvent.click(screen.getByRole("button", { name }));

      expect((await screen.findByRole("tooltip")).textContent).toBe(COPY.template.draftUnsaved);
      // A dialog's trigger around the locked button would open the question behind the reason.
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(act).not.toHaveBeenCalled();
    },
  );
});

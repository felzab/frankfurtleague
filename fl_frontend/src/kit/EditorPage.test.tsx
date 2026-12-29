// @vitest-environment jsdom
import { useState } from "react";

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { renderUnderNext } from "@/test-support/nextContexts";

import { EditorPage } from "./EditorPage";
import { SectionAct } from "./SectionAct";
import { TextField } from "./TextField";
import { useEditor } from "./useEditor";

import type { ActionAnswer } from "@/core/action";
import type { NextContexts } from "@/test-support/nextContexts";
import type { ConfirmQuestion } from "./ConfirmDialog";

const NAME = COPY.page.adminSpielorte;
const DONE: ActionAnswer = { ok: true, value: undefined };

const AT_ADDRESS: NextContexts = { pathname: "/admin/spielorte/ort-1", params: { spielort: "ort-1" } };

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
function LeavingEditor() {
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
  it("lands on the editor's first control", async () => {
    renderUnderNext(<LeavingEditor />, AT_ADDRESS);
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.deregister }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: COPY.shared.verb.deregister }));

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

// @vitest-environment jsdom
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { TURNSTILE_FIELD } from "@/core/turnstileToken";
import { renderUnderNext } from "@/test-support/nextContexts";

import { ReportDialog } from "./ReportDialog";

import type { ActionAnswer } from "@/core/action";

const reportPicture = vi.hoisted(() => vi.fn<(formData: FormData) => Promise<ActionAnswer>>(async () => ({ ok: true, value: undefined })));
vi.mock("./reportActs", () => ({ reportPicture }));

// The harm: every report fails on its missing token, with no error logged, while the reported picture stays up.
it("sends the report with its picture and the bot check's token", async () => {
  let mint: ((token: string) => void) | undefined;
  // Cloudflare's script, loaded before the dialog opens: jsdom fetches no script.
  vi.stubGlobal("turnstile", {
    render: (_: HTMLElement, options: { callback: (token: string) => void }) => {
      mint = options.callback;
      return "widget";
    },
    reset: () => undefined,
    remove: () => undefined,
  });
  renderUnderNext(
    <ReportDialog
      id="6890a1b2c3d4e5f607f00052"
      noun="photo"
      rules={{}}
      siteKey="key"
    />,
  );

  await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.report }));
  const dialog = within(await screen.findByRole("dialog"));
  act(() => mint?.("token"));
  await userEvent.click(dialog.getByRole("radio", { name: COPY.shared.pictureReason.sexual }));
  await userEvent.click(dialog.getByRole("button", { name: COPY.shared.verb.report }));

  await waitFor(() => expect(reportPicture).toHaveBeenCalledTimes(1));
  const sent = reportPicture.mock.calls[0]?.[0];
  expect([sent?.get("photo_id"), sent?.get(TURNSTILE_FIELD)]).toStrictEqual(["6890a1b2c3d4e5f607f00052", "token"]);
});

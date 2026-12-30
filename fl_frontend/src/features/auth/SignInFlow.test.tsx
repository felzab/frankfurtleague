// @vitest-environment jsdom
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { PUBLIC_COPY } from "@/core/copy/public";
import { COPY } from "@/core/copy/shared";
import { renderUnderNext } from "@/test-support/nextContexts";

import { SignInFlow } from "./SignInFlow";

const ADDRESS = "lena@example.com";

vi.mock("@/core/auth/browserClient", () => ({
  loadAuthClient: async () => ({ signIn: { emailOtp: async () => ({ error: { status: 403, code: "TOO_MANY_ATTEMPTS" } }) } }),
  usePreloadedAuthClient: () => undefined,
}));
vi.mock("./actions", () => ({ handleSignIn: async () => ({ ok: true, value: ADDRESS }) }));

// The harm: six empty boxes inviting a code that can never be accepted again, the right one included, and no press
// beside them that says it sends a new one.
it("returns to the address view, the address kept for the next code, once a code's tries are used up", async () => {
  let mint: ((token: string) => void) | undefined;
  // Cloudflare's script, loaded before the form shows: jsdom fetches no script.
  vi.stubGlobal("turnstile", {
    render: (_: HTMLElement, options: { callback: (token: string) => void }) => {
      mint = options.callback;
      return "widget";
    },
    reset: () => undefined,
    remove: () => undefined,
  });
  renderUnderNext(
    <SignInFlow
      next="/area"
      siteKey="key"
      rules={{}}
    />,
  );
  await userEvent.type(screen.getByRole("textbox"), ADDRESS);
  act(() => mint?.("token"));
  await userEvent.click(screen.getByRole("button", { name: PUBLIC_COPY.signIn.sendCode }));
  await userEvent.type(await screen.findByRole("textbox", { name: PUBLIC_COPY.signIn.code }), "123456");

  await screen.findByText(PUBLIC_COPY.signIn.refusal.codeSpent);
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: COPY.shared.emailAddress }).value).toBe(ADDRESS);
});

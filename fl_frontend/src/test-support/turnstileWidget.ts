import { act } from "@testing-library/react";
import { vi } from "vitest";

/**
 * Cloudflare's script as already loaded, since jsdom fetches none, answering the client-side rendering page's three
 * calls; the answer runs a callback of the widget last rendered by its name, as Cloudflare would.
 */
export function turnstileWidget(): (name: string, ...args: unknown[]) => void {
  let widget: Record<string, unknown> | undefined;
  vi.stubGlobal("turnstile", {
    render: (_: HTMLElement, options: Record<string, unknown>) => {
      widget = options;
      return "widget";
    },
    reset: () => undefined,
    remove: () => undefined,
  });

  return (name, ...args) => {
    const callback = widget?.[name];
    if (typeof callback !== "function") throw new Error(`the widget was rendered without its ${name}`);
    act(() => void Reflect.apply(callback, undefined, args));
  };
}

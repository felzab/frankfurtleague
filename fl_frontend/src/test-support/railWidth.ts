import { vi } from "vitest";

/** Every media query answered as at a rail's width, where a menu or a list opens as a popover: jsdom has none of the observers the phone's sheet uses. */
export function atRailWidth(): void {
  vi.spyOn(window, "matchMedia").mockImplementation((media) => Object.assign(new EventTarget(), { media, matches: true }) as MediaQueryList);
}

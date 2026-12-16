import { afterEach, beforeEach } from "vitest";

import { SITE_LOCALE } from "@/core/brand";

// For a file under `// @vitest-environment jsdom`; a node-environment file has no window and gets nothing here.
if (typeof window !== "undefined") {
  // jsdom answers `language` with `en-US`, which react-aria reads as its default where no `I18nProvider` is mounted,
  // and the test window pins `SITE_LOCALE` as the site does.
  Object.defineProperties(window.navigator, {
    language: { configurable: true, value: SITE_LOCALE },
    languages: { configurable: true, value: [SITE_LOCALE] },
  });

  // jsdom lays nothing out and animates nothing, so it has none of these, whatever the DOM's types declare: each is
  // widened to `Partial` where it is filled in.
  // react-aria's shared-element transition asks the tab indicator for its animations.
  (Element.prototype as Partial<Element>).getAnimations ??= () => [];
  // An opened list scrolls its option into view.
  (Element.prototype as Partial<Element>).scrollTo ??= () => undefined;
  // A held form scrolls the box it faults into view.
  (Element.prototype as Partial<Element>).scrollIntoView ??= () => undefined;
  // Nor does it hit-test a point: the sign-in code field asks what stands at its right edge, looking for a password
  // manager's badge to make room for, and here nothing ever does.
  (Document.prototype as Partial<Document>).elementFromPoint ??= () => null;
  // Nor does it size a box, so an observer of one, as a row measuring how much it holds, never hears a change.
  (globalThis as Partial<typeof globalThis>).ResizeObserver ??= class {
    observe = () => undefined;
    unobserve = () => undefined;
    disconnect = () => undefined;
  };
  // Nor does it evaluate a media query, which the editors' rails read as they mount, so every query answers unmatched
  // and never changes, as a page without a viewport renders the narrow layout.
  (window as Partial<Window>).matchMedia ??= (media: string): MediaQueryList =>
    Object.assign(new EventTarget(), {
      media,
      matches: false,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
    });

  // Testing Library sets this only where `beforeAll` is a global, which this config leaves off; unset, React stays
  // silent about a state update landing outside `act`.
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

  let thrownInCase: unknown[] | null = null;

  // A browser only logs what a handler or a frame callback threw, so here it fails the case it happened in, or the file
  // where it lands between cases, rather than scrolling past a green run.
  window.addEventListener("error", (event) => {
    event.preventDefault();
    if (thrownInCase !== null) thrownInCase.push(event.error);
    else
      queueMicrotask(() => {
        throw event.error;
      });
  });

  beforeEach(() => {
    thrownInCase = [];
  });

  afterEach(async () => {
    // Testing Library unmounts between cases only where `afterEach` is a global, which this config leaves off, and it is
    // loaded here so a node-environment file never loads `react-dom/client`.
    const [{ act, cleanup, screen }, { COPY }] = await Promise.all([import("@testing-library/react"), import("@/core/copy/shared")]);
    // The toast queue is the kit's module state, so a toast outlives its case: each is closed while the case's region
    // stands, which runs after a file's own hooks.
    for (const close of screen.queryAllByRole("button", { name: COPY.shared.close })) act(() => close.click());
    cleanup();

    const thrown = thrownInCase ?? [];
    thrownInCase = null;
    if (thrown.length === 1) throw thrown[0];
    if (thrown.length > 1) throw new AggregateError(thrown, "the page threw more than once");
  });
}

// @vitest-environment jsdom
import { createElement as h } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { assert, describe, expect, it, vi } from "vitest";

import { underNext } from "@/test-support/nextContexts";

// Next's font loader runs only inside its own build, so each face the layout calls at import answers empty.
vi.mock("next/font/google", () => {
  const face = () => ({ className: "", variable: "", style: { fontFamily: "" } });
  return { Anton: face, Inter: face, Raleway: face };
});

const { default: RootLayout } = await import("./layout");

describe("what every page inherits from the root layout", () => {
  // Without the link, or with its element anywhere but last, a slow device paints a page in pieces, and a table's column
  // widens under the reader as its later rows arrive; every test and the build still pass.
  it("holds the first paint until the body's last element is parsed", () => {
    const html = renderToStaticMarkup(
      underNext(h(RootLayout, { params: Promise.resolve({}), modal: h("aside"), children: h("main", null, h("p", null, "Absatz")) })),
    );
    const parsed = new DOMParser().parseFromString(html, "text/html");

    const link = parsed.head.querySelector('link[rel="expect"][blocking="render"]');
    assert(link !== null, "the head holds no render-blocking expect link");
    const href = link.getAttribute("href") ?? "";
    expect(href, "the link names an element of the document by its fragment").toMatch(/^#./);
    expect(parsed.body.lastElementChild?.id, "the element the link names is the body's last").toBe(href.slice(1));
  });
});

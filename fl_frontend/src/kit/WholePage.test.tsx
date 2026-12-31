// @vitest-environment jsdom
import { startTransition } from "react";

import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderUnderNext } from "@/test-support/nextContexts";

import { NavigationBar, NavigationLink, PageContent } from "./WholePage";

import type { NextContexts } from "@/test-support/nextContexts";
import type { ReactNode } from "react";

// Next's link, whose press calls `onNavigate` and navigates nowhere, and whose anchor says what it was asked to prefetch.
vi.mock("next/link");

type Router = NonNullable<NextContexts["router"]>;

/**
 * The navigations under way, settled after each test, since React entangles every pending action app-wide and one left
 * pending would hold every later test's navigation pending with it.
 */
const underWay: Array<() => void> = [];

async function arrive() {
  await act(async () => {
    for (const settle of underWay.splice(0)) settle();
  });
}

/**
 * A router whose every navigation stays pending until `arrive`, as Next's stays pending until the page it goes to is
 * read: its `push` runs an action of its own inside the navigation's transition, as Next's dispatch does.
 */
function heldRouter() {
  const navigation = vi.fn(() => {
    const read = Promise.withResolvers<void>();
    underWay.push(read.resolve);
    startTransition(async () => {
      await read.promise;
    });
  });
  const router: Router = { push: navigation, replace: navigation };
  return { router, navigation };
}

/** A page's content and the frame's bar beside it, as a frame places them. */
function page(router: Router, content: ReactNode) {
  return renderUnderNext(
    <>
      <NavigationBar placement="rail" />
      <PageContent>{content}</PageContent>
    </>,
    { router },
  );
}

/** A link of the page's content, as the kit draws one. */
const link = (href: string, words: string) => (
  <NavigationLink
    href={href}
    prefetch={false}>
    {words}
  </NavigationLink>
);

const bar = () => document.querySelector("[aria-hidden][data-pending]");

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await arrive();
});

describe("a navigation under `WholePages`", () => {
  // The harm: a second press of a link whose page is slow would ask the server for it again, and nothing shows it.
  it("goes to the address already pending once, however often it is pressed, and anew once it has arrived", async () => {
    const { router, navigation } = heldRouter();
    page(router, link("/admin/spielorte", "Spielorte"));

    fireEvent.click(screen.getByText("Spielorte"));
    fireEvent.click(screen.getByText("Spielorte"));
    expect(navigation).toHaveBeenCalledTimes(1);

    await arrive();
    fireEvent.click(screen.getByText("Spielorte"));
    expect(navigation).toHaveBeenCalledTimes(2);
  });

  // The harm: a slow navigation with no sign reads as a press that did nothing.
  it("marks the frame's bar while it is pending, until the page arrives", async () => {
    const { router } = heldRouter();
    page(router, link("/admin/spielorte", "Spielorte"));
    expect(bar()).toBeNull();

    fireEvent.click(screen.getByText("Spielorte"));
    expect(bar()).not.toBeNull();

    await arrive();
    expect(bar()).toBeNull();
  });

  // The harm: text typed into a page being left is lost with it, and a filter, a tab or a match opening its pop-up
  // that froze its own page would take its focus away, which the pop-up then has nothing to give back to.
  it("makes the page's content inert while a navigation leaves it, and not while one changing the query or opening the match pop-up is pending", async () => {
    const { router } = heldRouter();
    page(
      router,
      <>
        {link("?tab=2", "Spieltag 2")}
        {link("/saisons/2025-26/spiele/0123456789abcdef01234567", "Spiel")}
        {link("/admin/spielorte", "Spielorte")}
      </>,
    );
    const content = () => screen.getByText("Spieltag 2").closest("[inert]");

    fireEvent.click(screen.getByText("Spieltag 2"));
    expect(content()).toBeNull();
    await arrive();

    fireEvent.click(screen.getByText("Spiel"));
    expect(content()).toBeNull();
    await arrive();

    fireEvent.click(screen.getByText("Spielorte"));
    expect(content()).not.toBeNull();
    await arrive();
    expect(content()).toBeNull();
  });

  // The harm: the focus goes with the page left or stays on the frame's link, so the next Tab passes the new page by.
  it.each([
    { pressed: "a link of the page left", inFrame: false, field: false, part: "", holds: "Alle Spielorte" },
    { pressed: "a link of the frame", inFrame: true, field: false, part: "", holds: "Alle Spielorte" },
    { pressed: "a link of the frame, the new page's field taking the focus", inFrame: true, field: true, part: "", holds: "Suche" },
    { pressed: "a link to a part of the new page", inFrame: false, field: false, part: "#halle", holds: "Halle" },
  ])("leaves the focus in the page arrived at after $pressed, never on a page kept hidden", async ({ inFrame, field, part, holds }) => {
    // jsdom lays nothing out, so what is hidden is read off the style Next's `Activity` writes.
    vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
      return (this.closest('[style*="display: none"]') === null ? [new DOMRect()] : []) as unknown as DOMRectList;
    });
    const { router } = heldRouter();
    const spielorte = link("/admin/spielorte", "Spielorte");
    const frame = (main: ReactNode) => (
      <>
        {inFrame && spielorte}
        <PageContent>
          <main>{main}</main>
        </PageContent>
      </>
    );
    const left = (hidden: boolean) => (
      <div style={hidden ? { display: "none" } : undefined}>
        <h1>Spielplan</h1>
        <section id="halle">Halle des Spielplans</section>
        {!inFrame && spielorte}
      </div>
    );
    const view = renderUnderNext(frame(left(false)), { router });

    screen.getByText("Spielorte").focus();
    fireEvent.click(screen.getByText("Spielorte"));
    window.history.replaceState(null, "", `/${part}`);
    view.rerender(
      frame(
        <>
          {left(true)}
          <h1>Alle Spielorte</h1>
          <section id="halle">Halle</section>
          <button ref={(button) => (field ? button?.focus() : undefined)}>Suche</button>
        </>,
      ),
    );
    await arrive();

    expect(document.activeElement?.textContent).toBe(holds);
  });

  // The harm: a prefetched sign-in is drawn for a signed-in person, whom the proxy, skipping a prefetch, never sends on.
  it("never prefetches the sign-in or an address under it, whatever the link asks", () => {
    renderUnderNext(
      <>
        <NavigationLink
          href="/signin?return=%2Farea"
          prefetch>
          Konto
        </NavigationLink>
        <NavigationLink
          href="/signin/passkey"
          prefetch>
          Passkey
        </NavigationLink>
        <NavigationLink
          href="/signing-off"
          prefetch>
          Elsewhere
        </NavigationLink>
      </>,
    );

    const prefetchOf = (name: string) => screen.getByRole("link", { name }).getAttribute("data-prefetch");
    expect(prefetchOf("Konto")).toBe("false");
    expect(prefetchOf("Passkey")).toBe("false");
    expect(prefetchOf("Elsewhere")).toBe("true");
  });
});

"use client";

// Imports no kit module but `tv` and `LeaveGuard`, which import none: every kit link comes from here, so any other kit
// import could close a cycle, whose module would then be read before it is defined.
import { createContext, startTransition, useContext, useEffect, useOptimistic, useState } from "react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";

import { ROUTES } from "@/core/routes";

import { useAskToLeave } from "./LeaveGuard";
import { tv } from "./tv";

import type { ComponentProps, ReactNode } from "react";

/** A client navigation under way, `from` the page it was pressed on, which a link's relative address resolves against. */
type Pending = { href: string; path: string; search: string; from: URL };

/** Next's own two options for a navigation, which every navigating control of the kit hands over as it would to Next. */
type NavigateOptions = { replace?: boolean; scroll?: boolean };

type Navigation = {
  /** The address a client navigation is on its way to, from the press until the render that commits its page. */
  pending: Pending | null;
  /** Whether the pending navigation has lasted `SHOWN_AFTER`, from when the sign shows until the commit. */
  shown: boolean;
  navigate: (href: string, options?: NavigateOptions) => void;
  /** The last page of an area a client navigation left, its query kept, where Konto leads back to; gone after a reload. */
  leftArea: string | null;
};

/** The areas Konto is opened from, by the address each lies under. */
const AREAS = [ROUTES.admin.path(), ROUTES.area.path()];

const inArea = (path: string) => AREAS.some((area) => path === area || path.startsWith(`${area}/`));

/** How long a navigation is pending before its sign shows, so the fast ones, most of them, show nothing. */
const SHOWN_AFTER = 200;

const NavigationContext = createContext<Navigation | null>(null);

/** The fact `WholePages` holds, which throws outside it, where a reader would lose the pending navigation in silence. */
function useNavigation(reader: string): Navigation {
  const navigation = useContext(NavigationContext);
  if (navigation === null) throw new Error(`${reader} is called outside WholePages`);
  return navigation;
}

/** A navigation to `href` from the page it is pressed on, its address resolved as the browser resolves a link's. */
function pendingTo(href: string): Pending {
  const from = new URL(window.location.href);
  const url = new URL(href, from);
  return { href: `${url.pathname}${url.search}${url.hash}`, path: url.pathname, search: url.search, from };
}

/**
 * The pages under it, with no boundary above them, so a client navigation, which Next's router makes a transition,
 * keeps the page it leaves until the new one is complete.
 */
export function WholePages({ children }: { children: ReactNode }) {
  const router = useRouter();
  // Set inside the navigation's own transition, so React drops it in the very render that commits the new page.
  const [pending, setPending] = useOptimistic<Pending | null>(null);
  // Held here, since the server rendering Konto knows only where the person's landing leads.
  const [leftArea, setLeftArea] = useState<string | null>(null);
  const shown = useShownAfterDelay(pending !== null);
  const navigate = (href: string, { replace = false, scroll = true }: NavigateOptions = {}) => {
    const next = pendingTo(href);
    // A second press of the address already on its way asks nothing new of the server.
    if (next.href === pending?.href) return;
    startTransition(() => {
      setPending(next);
      // Set in the navigation's transition, so it commits with the page the navigation goes to.
      if (inArea(next.from.pathname)) setLeftArea(`${next.from.pathname}${next.from.search}`);
      if (replace) router.replace(href, { scroll });
      else router.push(href, { scroll });
    });
  };
  return <NavigationContext value={{ pending, shown, navigate, leftArea }}>{children}</NavigationContext>;
}

/**
 * Whether `on` has held for `SHOWN_AFTER`: one timer from the moment it turns on, which a second navigation superseding
 * the first leaves running, so the sign never gaps; off the moment `on` is.
 */
function useShownAfterDelay(on: boolean) {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = window.setTimeout(() => setWaited(true), SHOWN_AFTER);
    return () => {
      window.clearTimeout(timer);
      setWaited(false);
    };
  }, [on]);
  return on && waited;
}

/**
 * Which of a list's addresses the pending navigation goes to, so the list marks it current at the press; one naming no
 * query matches by its path alone.
 */
export function usePressed<Href extends string>(hrefs: ReadonlyArray<Href>): Href | undefined {
  const { pending } = useNavigation("usePressed");
  if (pending === null) return undefined;
  return hrefs.find((href) => {
    const { pathname, search } = new URL(href, pending.from);
    return pathname === pending.path && (search === "" || search === pending.search);
  });
}

/** The last page of an area a client navigation left (`leftArea`): `null` before one has. */
export function useLeftArea(): string | null {
  return useNavigation("useLeftArea").leftArea;
}

/** Whether the pending navigation stays on the page's own path, as a filter or a tab does. */
const staysOnPath = (pending: Pending) => pending.path === pending.from.pathname;

/** The match pop-up's address segment by segment, each of its two dynamic segments `[name]`. */
const POP_UP = ROUTES.spiel.path("[saison]", "[spiel]").split("/");

/**
 * Whether the pending navigation leaves the page: one neither staying on its path nor opening the match pop-up, which
 * the root's intercepting route lays over every page, so the match pressed keeps its focus for the pop-up to give back.
 */
const leavesPage = (pending: Pending) => {
  if (staysOnPath(pending)) return false;
  const segments = pending.path.split("/");
  return !(
    segments.length === POP_UP.length &&
    POP_UP.every((segment, index) => (segment.startsWith("[") ? segments[index] !== "" : segment === segments[index]))
  );
};

/** The query of a navigation pending to the page's own path, as a filter changes it; `null` while none is. */
export function usePendingQuery(): URLSearchParams | null {
  const { pending } = useNavigation("usePendingQuery");
  return pending !== null && staysOnPath(pending) ? new URLSearchParams(pending.search) : null;
}

const bar = tv({
  // Never pressed and never read: the page under it stays the one to press, and the sign is a visual one alone.
  base: "pointer-events-none fixed inset-x-0 z-20 h-0.75 overflow-hidden opacity-0 data-shown:opacity-100 data-shown:transition-opacity data-shown:duration-(--motion-in)",
  variants: {
    // At the top edge of the page area, under the band on a phone and under the title strip beside the rail on desktop,
    // its start following the rail's width as it collapses; under the classic header.
    placement: {
      rail: "top-(--rail-band) lg:start-(--rail-width) lg:top-(--rail-strip)",
      classic: "top-(--classic-header)",
    },
  },
});

/**
 * The one sign that a navigation is under way: a thin bar at the top of the page area, which each frame places once,
 * outside every link and every scroll box. It shows once a navigation has been pending `SHOWN_AFTER`, fading in where
 * motion is welcome and at once where it is not, and goes in the render that commits the new page. Where motion is
 * welcome a segment crosses it (`kit-navigation`, in the tokens); where it is not the whole bar pulses, since a
 * loading sign never stops. Its segment is the brand green, which keeps 4.5:1 on every ground of the page in both
 * themes.
 */
export function NavigationBar({ placement }: { placement: "rail" | "classic" }) {
  const { shown } = useNavigation("NavigationBar");
  return (
    <span
      aria-hidden
      data-shown={shown || undefined}
      className={bar({ placement })}>
      <span className="block h-full w-1/3 animate-[kit-navigation_1.2s_ease-in-out_infinite] rounded-full bg-brand motion-reduce:w-full motion-reduce:animate-pulse" />
    </span>
  );
}

/**
 * The page's own content, inert while a navigation leaving the page is pending, so nothing typed or pressed in a page
 * being left reaches it, while the frame around it stays pressable, so a second press still wins.
 */
export function PageContent({ children }: { children: ReactNode }) {
  const { pending } = useNavigation("PageContent");
  return (
    <div
      // No box, so it moves nothing and takes no picture of its own in a page's cross-fade.
      className="contents"
      inert={pending !== null && leavesPage(pending)}>
      {children}
    </div>
  );
}

/** A client navigation through the fact `WholePages` holds, for a control that navigates on its own press. */
export function useNavigate(): Navigation["navigate"] {
  return useNavigation("useNavigate").navigate;
}

/**
 * Whether an address is the sign-in's or lies under it, which no link prefetches: the proxy sends a signed-in person on
 * from a page load of it, but its matcher never runs on a prefetch, so a prefetched sign-in would be drawn for them.
 */
function isSignIn(href: string) {
  const path = href.split(/[?#]/, 1)[0];
  return path === ROUTES.signIn.path() || path?.startsWith(`${ROUTES.signIn.path()}/`) === true;
}

/**
 * Next's link, whose same-site press, the one Next hands `onNavigate`, goes through the fact `WholePages` holds, asking
 * first where it leaves a page whose editor holds unsaved changes.
 */
export function NavigationLink({
  href,
  replace,
  scroll,
  prefetch,
  ...props
}: Omit<ComponentProps<typeof NextLink>, "href" | "onNavigate"> & { href: string }) {
  const navigation = useContext(NavigationContext);
  const ask = useAskToLeave();
  return (
    <NextLink
      {...props}
      href={href}
      replace={replace}
      scroll={scroll}
      prefetch={isSignIn(href) ? false : prefetch}
      onNavigate={
        navigation === null
          ? undefined
          : (event) => {
              event.preventDefault();
              const leave = () => navigation.navigate(href, { replace, scroll });
              if (ask !== null && leavesPage(pendingTo(href))) ask(leave);
              else leave();
            }
      }
    />
  );
}

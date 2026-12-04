import "./globals.css";

import { Anton, Inter, Raleway } from "next/font/google";

import { SITE_LOCALE, SITE_URL } from "@/core/brand";
import { COPY } from "@/core/copy/shared";
import { BrandSprite } from "@/kit/BrandSprite";
import { RootProviders } from "@/kit/RootProviders";
import { ThemeColor } from "@/kit/ThemeColor";
import { WholePages } from "@/kit/WholePage";
import { SITE_OPEN_GRAPH } from "@/shared/utils/metadata";
import { SHARE_IMAGE } from "@/shared/utils/shareImage";

import type { Metadata, Viewport } from "next";

// Every face is `optional`: its specification uses a face only where it has loaded for the text's first paint, and
// never draws text in the face once it has been painted in a stand-in, a redraw that moves the league table's and the
// search's figures. Headless Chromium breaks the second promise on a slow first visit: it swaps a late face in at the
// load event, after the first paint, and the page shifts. The `expect` link below holds the first paint until the body
// is parsed and waits for no font, so a face loaded by then is used and one arriving later still swaps. Anton's
// stand-in is the global styles' own face, fitted to the capitals Anton sets: the automatic one fits lowercase.
const anton = Anton({
  weight: "400",
  subsets: ["latin"],
  display: "optional",
  variable: "--font-anton",
  adjustFontFallback: false,
  fallback: ["Anton Fallback"],
});

// No `weight`, since pinning one leaves every other weight to the browser to fake, and no italic, since with font
// synthesis off in the global styles an `italic` sets upright.
const raleway = Raleway({
  subsets: ["latin"],
  display: "optional",
  variable: "--font-raleway",
});

// Loaded for the numerals: `--font-numeric` resolves here, so the columned readouts keep tabular
// figures whatever face the headings and the body take.
const inter = Inter({
  subsets: ["latin"],
  display: "optional",
  // The public league table sets its figures in this face, so it is preloaded like the other two.
  variable: "--font-inter",
});

/**
 * Nothing here names one page, since a description, a canonical or an og:url set here would stand on every page
 * declaring none, a signed-in one or one a mail opens among them.
 */
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    template: `%s | ${COPY.brand.name}`,
    // Next requires it beside a template; a page naming no title of its own shows the league's name alone.
    default: COPY.brand.name,
  },
  // For a page declaring no `openGraph` of its own; `pageMetadata` spreads the same image into each page's.
  openGraph: { ...SITE_OPEN_GRAPH, ...SHARE_IMAGE },
  // Without this X falls back to a small square thumbnail; the rest is inherited.
  twitter: {
    card: "summary_large_image",
  },
};

/**
 * No page has a boundary above it, so a route's prerendered shell is empty, which the build refuses unless the highest
 * `instant` config of the route, which the root's is for every route, says `false`.
 */
export const instant = false;

/**
 * The system scheme for the browser's own ground and controls in a bare error document, the one place neither the
 * stylesheet nor the theme script, whose `color-scheme` on the root wins over this, has set them.
 */
export const viewport: Viewport = {
  colorScheme: "light dark",
};

/**
 * The body's last element, which the `expect` link holds the first paint for, so every box sized by content later in
 * the document, such as a table's column by its later rows, is laid out whole before anything is painted.
 */
const DOCUMENT_END = "document-end";

/** `modal` is the slot where a match row, on the landing or a season page, opens its match as a pop-up. */
export default function RootLayout({ children, modal }: LayoutProps<"/">) {
  return (
    <html
      lang={SITE_LOCALE}
      suppressHydrationWarning
      // The scroll container is `<html>`, never `<body>`, and its track always shows, so a page that grows keeps its
      // width and a full-width line meets the track, where a reserved gutter would stand empty on a short page.
      className={`${anton.variable} ${raleway.variable} ${inter.variable} overflow-y-scroll`}>
      <head>
        {/* Only a link parsed before the body can block rendering. Chrome and Edge from 124 and Safari from 18.2 honour
            the link type; a browser without it, Firefox among them, paints the document as it parses it, which a slow
            device may do in pieces. Where the element never comes, the end of parsing lifts the block. The block lasts
            as long as parsing the document takes, so React's own form of it gives up past 512 kB, where holding the
            paint costs more than a late shift: a page growing towards that size needs the same cap. */}
        <link
          rel="expect"
          href={`#${DOCUMENT_END}`}
          blocking="render"
        />
      </head>
      {/* No containing-block trigger on either root: one would make
          the page the containing block for every portalled overlay. */}
      <body className="flex min-h-dvh w-full flex-col bg-bg font-primary text-fg antialiased">
        <BrandSprite />
        <RootProviders>
          <ThemeColor />
          {/* No boundary above the pages: a page opened by address is one document, and a click keeps the page it
              leaves until the next is complete. */}
          <WholePages>
            {children}
            {modal}
          </WholePages>
        </RootProviders>
        {/* After every page's content, so the first paint holds all of it. Next's scripts follow it and lay out
            nothing, so they are parsed after that paint. A template draws no box. */}
        <template id={DOCUMENT_END} />
      </body>
    </html>
  );
}

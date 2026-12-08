import optimizeLocales from "@react-aria/optimize-locales-plugin";

import { SITE_LOCALE } from "./src/core/brand";

import type { NextConfig } from "next";

// React Aria's strings stay for every locale an `I18nProvider` sets and for its fallback `en-US`, without which a date
// out of bounds crashes the page in a browser not set to German (adobe/react-spectrum#6427).
const localeOptimization = optimizeLocales.turbopack({ locales: [SITE_LOCALE, "en-US"] });

const nextConfig: NextConfig = {
  // `compress` stays on: Cloudflare encodes a page again in the visitor's encoding but passes a static file on in
  // Next's gzip, which measured smaller than its own zstd on the same file.

  // A page opened before a deploy loads the new build whole on its next navigation rather than asking for the old
  // build's chunks and actions; a build handed no version, the gate's and the local stack's, sets no id.
  deploymentId: process.env.APP_VERSION || undefined,
  // Next names itself on every response by default, which tells a scanner which framework's flaws to try.
  poweredByHeader: false,
  // `/_next/image` answers 404 rather than resizing for anyone who asks: the one picture, a sponsor's logo, is an SVG,
  // and a raster one drawn later is served at its file's full size until this key goes.
  images: { unoptimized: true },
  async headers() {
    return [
      {
        // Not `immutable`, which holds only for a content-hashed name: a replaced icon lands at the same address.
        source: "/icons/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, must-revalidate",
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      {
        // A matchday's link shared while the Spielplan stood at the season's own address still opens that matchday.
        source: "/saisons/:saison(\\d{4})",
        has: [{ type: "query", key: "tab" }],
        destination: "/saisons/:saison/spielplan",
        permanent: true,
      },
    ];
  },
  turbopack: {
    rules: { ...localeOptimization.rules },
  },
  experimental: {
    // Left on, every `next build` waits up to ten seconds on an upgrade prompt and, run by a coding agent, stops with
    // instructions for that agent.
    agentUpgrade: false,
  },
  output: "standalone",
  // The server's own trace, under Next's key `next-server`, carries sharp, which only the image optimiser, off above,
  // loads.
  outputFileTracingExcludes: {
    "next-server": ["**/node_modules/sharp/**/*", "**/node_modules/@img/**/*"],
  },
  // Next skips its type check whole, which the gate's frontend scope runs as tsc on every CI event, the publish job
  // needing it green.
  typescript: { ignoreBuildErrors: true },
  // TypeScript alone: Next's default also serves a `route.js` or a `page.jsx`, which tsc (`allowJs` off),
  // the lint globs and every sweep over handlers and pages never read.
  pageExtensions: ["tsx", "ts"],
  cacheComponents: true,
  // Next's documented pairing with `cacheComponents`: a prefetch never carries what waits on `connection()`, which
  // keeps the match editor's fixture fresh.
  partialPrefetching: true,
  // No `reactCompiler`: measured at 6.5 to 11.7 KB gzipped per page for memoization this app needs in
  // two admin views, both hand-written.
};

export default nextConfig;

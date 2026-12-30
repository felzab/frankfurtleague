"use client";

import { catchError } from "next/error";

import { COPY } from "@/core/copy/shared";
import { useReportClientCrash } from "@/shared/hooks/useReportClientCrash";

import { RailFrame } from "./RailFrame";
import { StatusPage } from "./StatusPage";

import type { Route } from "next";
import type { ErrorInfo } from "next/error";
import type { RailGroup } from "./FrameNav";
import type { BarOrBack, RailPageHead } from "./RailFrame";

/** One read for every render, which `use` would otherwise meet as a new promise each time and wait on afresh. */
const NOBODY = Promise.resolve(null);

/**
 * What a failed frame is drawn again with: its menu and its way back where the area has its own. `signIn` is a public
 * frame's foot, where nobody is signed in.
 */
type FailedFrame = {
  groups: ReadonlyArray<RailGroup>;
  signIn?: Route;
} & BarOrBack<Route>;

/** The error card of a rail frame's failure, its title in the strip and its retry, inside the frame's band and bar. */
export function RailError({ error, retry, scope }: { error: unknown; retry: () => void; scope: RailPageHead["scope"] }) {
  useReportClientCrash(error);
  return (
    <StatusPage
      scope={scope}
      title={COPY.shared.failure.unnamed}
      card={{ tone: "danger", next: { retry } }}
    />
  );
}

/** The `error.tsx` of every signed-in area. */
export function AreaError(failed: { error: unknown; retry: () => void }) {
  return (
    <RailError
      {...failed}
      scope="area"
    />
  );
}

function FrameFailure({ signIn, ...frame }: FailedFrame, { error, retry }: ErrorInfo) {
  // Drawn again without the reads that failed: no season and no account, so nothing in it can fail the same way.
  return (
    <RailFrame
      {...frame}
      foot={signIn === undefined ? { kind: "account", account: NOBODY } : { kind: "signIn", href: signIn }}>
      <RailError
        error={error}
        retry={retry}
        scope={signIn === undefined ? "area" : "saison"}
      />
    </RailFrame>
  );
}

/**
 * Around a rail frame, for a failure of the seasons or the account its layout hands down unawaited, which the area's
 * `error.tsx` inside that layout never catches.
 */
export const RailFrameBoundary = catchError(FrameFailure);

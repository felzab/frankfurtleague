import { Fragment } from "react";

import { tv } from "./tv";

import type { RecordText } from "@/core/copy";

/**
 * An address wraps rather than being cut, since a touch reaches no tooltip, by `anywhere` rather than `break-word`,
 * which holds an inline-block part at its longest so that the part would widen the box.
 */
export const addressWords = tv({ base: "min-w-0 wrap-anywhere hyphens-none" });

/** Marked rather than read off its words, since a club's name may hold an „@“ and a „.“ as well. */
export type AddressText = RecordText & { readonly address: true };

export function isAddress(name: object | string): name is AddressText {
  return typeof name !== "string" && "address" in name;
}

function Dotted({ part }: { part: string }) {
  return part.split(/(?=\.)/u).map((piece, index) => (
    // The pieces are fixed for one address, so their place is their identity.
    <Fragment key={index}>
      {index > 0 && <wbr />}
      {piece}
    </Fragment>
  ));
}

/**
 * Each part is an inline block a line takes whole while it fits, so „konrad.kuhn@“ stands over „example.com“ rather
 * than a full line leaving „.com“ alone under it.
 */
export function AddressWords({ address }: { address: string }) {
  const at = address.lastIndexOf("@") + 1;
  const parts = at === 0 ? [address] : [address.slice(0, at), address.slice(at)];
  return parts.map((part, index) => (
    <Fragment key={index}>
      {index > 0 && <wbr />}
      <span className="inline-block">
        <Dotted part={part} />
      </span>
    </Fragment>
  ));
}

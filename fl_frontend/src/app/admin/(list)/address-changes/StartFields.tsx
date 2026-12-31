"use client";

import { useState } from "react";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { asSignInIdentifier } from "@/core/emailAddress";
import { Callout } from "@/kit/Callout";
import { TextField } from "@/kit/TextField";

/** The address on file warns as soon as it has a change on the list, since the start ends that change. */
export function StartFields({
  running,
}: {
  /** The addresses the list holds a change for, as the server stores them. */
  running: readonly string[];
}) {
  const [typed, setTyped] = useState("");
  return (
    <>
      <TextField
        label={COPY.shared.addressChange.current}
        name="address"
        kind="email"
        onChange={setTyped}
      />
      {running.includes(asSignInIdentifier(typed)) && (
        <Callout
          tone="warn"
          text={ADMIN_COPY.addressChange.replaces}
        />
      )}
      <TextField
        label={COPY.shared.addressChange.new}
        name="email"
        kind="email"
        description={ADMIN_COPY.addressChange.askFirst}
      />
    </>
  );
}

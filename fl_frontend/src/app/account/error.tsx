"use client";

import { RailError } from "@/kit/RailFrameBoundary";

export default function AccountError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RailError
      error={error}
      retry={retry}
      scope="area"
    />
  );
}

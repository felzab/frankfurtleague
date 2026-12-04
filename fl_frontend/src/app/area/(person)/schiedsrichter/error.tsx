"use client";

import { RailError } from "@/kit/RailFrameBoundary";

export default function SchiedsrichterError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RailError
      error={error}
      retry={retry}
      scope="area"
    />
  );
}

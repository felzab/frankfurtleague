"use client";

import { RailError } from "@/kit/RailFrameBoundary";

export default function SaisonsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RailError
      error={error}
      retry={retry}
      scope="saison"
    />
  );
}

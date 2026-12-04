import type { DoubledExports } from "@/test-support/authDoubles";

/** The sign-in library's browser client, loaded at once, whose passkey prompt is `prompt` in place of the platform's. */
export function browserClientDouble(prompt: (...args: never[]) => unknown): DoubledExports {
  return {
    loadAuthClient: async () => ({ signIn: { passkey: prompt } }),
    usePreloadedAuthClient: () => undefined,
  };
}

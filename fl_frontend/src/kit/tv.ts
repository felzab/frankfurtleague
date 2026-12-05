import { extendTailwindMerge } from "tailwind-merge";
import { createTV } from "tailwind-variants/lite";

/**
 * Every kit recipe's builder, whose merger knows a closed list of names in some of Tailwind's namespaces, so the
 * theme's own are taught to it here, else `shadow-menu` would be read as a shadow colour and dropped beside a real one.
 */
export const tv = createTV({
  twMerge: extendTailwindMerge({
    extend: {
      theme: {
        container: [
          "popover",
          "signin",
          "question",
          "card",
          "bracket-narrow",
          "bracket",
          "dialog",
          "field",
          "form",
          "classic",
          "content",
          "measure",
          "panel",
        ],
        shadow: ["menu", "dialog"],
        tracking: ["display", "caps"],
        blur: ["scrim"],
      },
      // The theme's hover layer is a background image: read as a fill colour, as the merger reads any unknown
      // `bg-*`, it would drop a fill beside it, and the layer is laid over a fill.
      classGroups: {
        "bg-image": [{ bg: ["layer"] }],
      },
    },
  }),
});

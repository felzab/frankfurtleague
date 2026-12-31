import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";

import { FLLogo } from "./FLLogo";
import { hoverLook } from "./hoverStyles";
import { tv } from "./tv";
import { NavigationLink } from "./WholePage";

const brand = tv({
  slots: {
    // It sets no colour of its own, so the layer is 12 % of the words of the ground it stands on, the band's or the page's.
    root: `flex min-w-0 items-center gap-3 rounded-lg ${hoverLook({ host: "link" })}`,
    mark: "h-8 w-auto shrink-0",
    wordmark: "font-heading text-xl tracking-caps whitespace-nowrap uppercase",
  },
  variants: {
    ground: {
      // In the collapsed rail a touch screen's 40-px link reaches 8 px into the head's inset so that the mark stays
      // centred, and `lg:` keeps that off a phone's frame, which the same band heads.
      band: {
        // The head keeps its inset rather than centring, since an area's way back is wider than the collapsed rail and a
        // centred head would clip its chevron.
        // In pixels, since a finger needs no more under enlarged text, whose season button needs the room.
        root: "justify-center pointer-coarse:h-10 pointer-coarse:min-w-[40px] lg:group-data-collapsed:pointer-coarse:-ms-2",
        mark: "text-brand-accent lg:group-data-collapsed:w-6",
        wordmark: "text-on-brand lg:group-data-collapsed:hidden @max-[22rem]:hidden",
      },
      // The classic frame's band, which no season button shares, so the wordmark shows down to a 320-px phone: 18 rem
      // inside the band's inset.
      classicBand: {
        root: "justify-center pointer-coarse:h-10 pointer-coarse:min-w-10",
        mark: "text-brand-accent",
        wordmark: "text-on-brand @max-[18rem]:hidden",
      },
      // The page's own ground, as in the footer: the dark green on light, the brand green on dark.
      // It takes a second line where enlarged text leaves a phone no room for one.
      page: { mark: "text-brand-solid dark:text-brand", wordmark: "whitespace-normal text-fg" },
    },
  },
});

/** The league's mark and wordmark, leading to the landing; its name is the league's whether the wordmark shows or not. */
export function Brand({ ground }: { ground: "band" | "classicBand" | "page" }) {
  const { root, mark, wordmark } = brand({ ground });
  return (
    <NavigationLink
      href={ROUTES.home.path()}
      aria-label={COPY.brand.name}
      data-kit-focus="ring"
      className={root()}>
      <FLLogo className={mark()} />
      <span
        aria-hidden
        className={wordmark()}>
        {COPY.brand.name}
      </span>
    </NavigationLink>
  );
}

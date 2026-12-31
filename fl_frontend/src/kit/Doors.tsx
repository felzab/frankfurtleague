import { SERVER_COPY } from "@/core/serverCopy";

import { BlockBox } from "./BlockBox";
import { cardSurface } from "./cardStyles";
import { LandingSection } from "./LandingSection";
import { Link } from "./Link";
import { SocialButtons } from "./SocialButtons";
import { tv } from "./tv";

import type { Copy } from "@/core/copy";
import type { Route } from "next";
import type { ComponentProps, ReactElement } from "react";

type WayOn = { label: Copy; href: Route };
type DoorWords = { title: Copy; text?: Copy };

const doors = tv({
  slots: {
    root: "grid gap-4",
    // Narrower padding where only enlarged text makes it this narrow, so the act fits.
    door: `grid content-start gap-3 ${cardSurface()} p-6 @max-[11rem]:p-2`,
    title: "text-base font-semibold",
    text: "text-base text-fg-muted",
    link: "text-base",
    act: "mt-1",
  },
  variants: {
    // Two side by side from 42 rem of the block's own width; the one left once the school's door goes takes the full width.
    pair: { true: { root: "@2xl:grid-cols-2" } },
  },
});

/** One way in, its title the section's third heading step, or the second where it stands alone under a page's title. */
export function Door({ title, text, link, level = 3, act }: DoorWords & { link?: WayOn; level?: 2 | 3; act: ReactElement }) {
  const slots = doors();
  const Title = level === 2 ? "h2" : "h3";
  return (
    <div className={slots.door()}>
      <Title className={slots.title()}>{title}</Title>
      {text !== undefined && <p className={slots.text()}>{text}</p>}
      {link !== undefined && (
        <p className={slots.link()}>
          <Link
            href={link.href}
            placement="standalone"
            label={link.label}
          />
        </p>
      )}
      <div className={slots.act()}>{act}</div>
    </div>
  );
}

/** The ways in as their own section, the school's door standing only while an application window is open. */
export function Doors({
  eyebrow,
  more,
  school,
  question,
}: {
  eyebrow: Copy;
  more: NonNullable<ComponentProps<typeof LandingSection>["more"]>;
  /** Only while a window is open. */
  school?: DoorWords & { act: WayOn };
  /** `link` leads to the answers already written, above the ways to ask. */
  question: DoorWords & { link: WayOn } & ComponentProps<typeof SocialButtons>;
}) {
  const { email, instagram, threads } = question;
  return (
    <LandingSection
      eyebrow={eyebrow}
      title={SERVER_COPY.landing.doors.title(school !== undefined)}
      more={more}>
      <BlockBox>
        <div className={doors({ pair: school !== undefined }).root()}>
          {school !== undefined && (
            <Door
              title={school.title}
              text={school.text}
              act={
                <Link
                  href={school.act.href}
                  placement="button"
                  look="primary"
                  label={school.act.label}
                />
              }
            />
          )}
          <Door
            title={question.title}
            text={question.text}
            link={question.link}
            act={
              <SocialButtons
                email={email}
                instagram={instagram}
                threads={threads}
              />
            }
          />
        </div>
      </BlockBox>
    </LandingSection>
  );
}

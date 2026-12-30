import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";

import { ClassicTitle, PageHead } from "./ClassicPage";
import { Facts } from "./Facts";
import { Link } from "./Link";
import { OneShotEnd, OneShotForm } from "./OneShot";
import { ClassicStatusPage } from "./StatusCard";

import type { Copy, TextLink } from "@/core/copy";
import type { ComponentProps } from "react";
import type { Fact } from "./Facts";
import type { EndState } from "./OneShot";

// The end a mailed page's answer reaches, handed on from the one-shot submit, which no page imports but this template.
export type { EndState } from "./OneShot";

/**
 * What a mailed page shows once its link is read: its question, whose acts send the token the page carries, or an end
 * the page names before any answer.
 */
export type MailedState =
  | ({
      state: "question";
      title: Copy;
      facts?: ReadonlyArray<Fact>;
      /** None on the application form, whose title says all there is before its boxes. */
      sentence?: Copy;
      /** A second sentence, a paragraph of its own under the first: how long the answer waits. */
      sentenceAfter?: Copy;
      /** The words closing the sentence, around the privacy notice's link. */
      more?: PrivacyMore;
    } & Omit<ComponentProps<typeof OneShotForm>, "head">)
  | ({ state: "end" } & EndState);

type PrivacyMore = (link: TextLink) => readonly [Copy, TextLink, Copy];

/** The sentence's close, after a space: the catalogue's words around the privacy notice's link. */
function More({ more }: { more: PrivacyMore }) {
  const [before, link, after] = more({ href: ROUTES.privacyNotice.path(), label: COPY.page.privacyNotice });
  return (
    <>
      {" "}
      {before}
      <Link
        href={link.href}
        placement="text"
        label={link.label}
      />
      {after}
    </>
  );
}

async function MailedBody({ page }: { page: Promise<MailedState> }) {
  const props = await page;
  switch (props.state) {
    case "end":
      return (
        <ClassicStatusPage
          tone={props.tone}
          title={props.title}
          sentence={props.sentence}
          next={props.next}
          quiet={props.quiet}
        />
      );
    case "question": {
      const { state: _state, title, facts, sentence, sentenceAfter, more, ...form } = props;
      return (
        <OneShotForm
          {...form}
          head={
            <>
              {/* A form of boxes heads the page as every classic page does; a question holds its title in its card. */}
              {form.boxes === true ? <PageHead title={title} /> : <ClassicTitle text={title} />}
              {facts !== undefined && facts.length > 0 && (
                <Facts
                  facts={facts}
                  look={form.boxes === true ? "boxed" : "free"}
                />
              )}
              {sentence !== undefined && (
                <p className="text-base">
                  {sentence}
                  {more !== undefined && <More more={more} />}
                </p>
              )}
              {sentenceAfter !== undefined && <p className="text-base">{sentenceAfter}</p>}
            </>
          }
        />
      );
    }
  }
}

/**
 * The one shape of the pages a mail opens and of the application's address naming no season, whose state is a function
 * of the page's read, so the page arrives whole with it.
 */
export function MailedPage({ page }: { page: Promise<MailedState> }) {
  return (
    // Outermost, so the state a done answer's re-render reads never takes the end.
    <OneShotEnd>
      <MailedBody page={page} />
    </OneShotEnd>
  );
}

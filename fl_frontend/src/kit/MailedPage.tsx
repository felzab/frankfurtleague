import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";

import { ClassicTitle, PageHead } from "./ClassicPage";
import { Facts } from "./Facts";
import { Link } from "./Link";
import { OneShotEnd, OneShotForm } from "./OneShot";
import { ClassicStatusPage } from "./StatusCard";

import type { BoxRules } from "@/core/boxRules";
import type { Copy, TextLink } from "@/core/copy";
import type { ReactNode } from "react";
import type { Fact } from "./Facts";
import type { EndState, OneShotActs, OneShotRun } from "./OneShot";

// The end a mailed page's answer reaches, handed on from the one-shot submit, which no page imports but this template.
export type { EndState } from "./OneShot";

/**
 * What a mailed page shows once its link is read: its question, whose acts send the token the page carries, or an end
 * the page names before any answer, a refusal naming an end reaching one of these rather than the stale-page line.
 */
export type MailedState =
  | {
      state: "question";
      title: Copy;
      facts?: ReadonlyArray<Fact>;
      /** None on the application form, whose title says all there is before its boxes. */
      sentence?: Copy;
      /** A second sentence, a paragraph of its own under the first: how long the answer waits. */
      sentenceAfter?: Copy;
      /** The words closing the sentence, around the privacy notice's link. */
      more?: PrivacyMore;
      run: OneShotRun;
      /** What the browser's pass holds the fields to: the main act's lane's rules, read on the server. */
      rules: BoxRules;
      acts: OneShotActs;
      /** What the form posts unseen beside its fields: the link's token. */
      carry: Readonly<Record<string, string>>;
      /** The main act's press asks the passkey touch for the address the page was drawn for, an administrator's. */
      touch?: { holder: string };
      /** The bot check's public key, on a page no link's token admits. */
      botCheck?: { siteKey: string };
      /** The form posts a replay key, where a press whose answer was lost may have landed. */
      replays?: boolean;
      /** The fields stand in `Section` boxes, filling the column. */
      boxes?: boolean;
      /** A sentence the press rests on, at the footer's start beside the acts. */
      note?: ReactNode;
      /** The id of the words describing the acts to a screen reader, such as `note`'s own. */
      describedBy?: string;
      /** The answer's fields, the kit's, each with its `name`. */
      children?: ReactNode;
    }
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
          next={props.next}
          quiet={props.quiet}
        />
      );
    case "question":
      return (
        <OneShotForm
          run={props.run}
          rules={props.rules}
          acts={props.acts}
          carry={props.carry}
          touch={props.touch}
          botCheck={props.botCheck}
          replays={props.replays}
          boxes={props.boxes}
          note={props.note}
          describedBy={props.describedBy}
          head={
            <>
              {/* A form of boxes heads the page as every classic page does; a question holds its title in its card. */}
              {props.boxes === true ? <PageHead title={props.title} /> : <ClassicTitle text={props.title} />}
              {props.facts !== undefined && props.facts.length > 0 && (
                <Facts
                  facts={props.facts}
                  look={props.boxes === true ? "boxed" : "free"}
                />
              )}
              {props.sentence !== undefined && (
                <p className="text-base">
                  {props.sentence}
                  {props.more !== undefined && <More more={props.more} />}
                </p>
              )}
              {props.sentenceAfter !== undefined && <p className="text-base">{props.sentenceAfter}</p>}
            </>
          }>
          {props.children}
        </OneShotForm>
      );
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

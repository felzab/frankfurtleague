import "server-only";

import { BRAND_SOLID, KONTAKT_EMAIL, SITE_LOCALE, VEREIN_ADDRESS, VEREIN_NAME } from "./brand";
import { LINE_SEPARATOR, lineOf } from "./copy";
import { COPY } from "./copy/shared";
import { ROUTES } from "./routes";
import { SERVER_COPY } from "./serverCopy";

import type { Copy } from "./copy";

/**
 * Whom a mail reaches and in what standing, which decides its sender, its „Nicht du?“ line and its Art. 21 line, so no
 * caller can pair them apart: a person signing in, the holder told of a change to what signs in, an address somebody
 * else typed hearing from the league first, or anyone else. The ban's notice is the one first communication outside
 * `firstContact`, whose „Nicht du?“ would promise a deletion a ban does not make: its builder sets the Art. 21 line as
 * its own last paragraph.
 */
type MailAudience = "signIn" | "security" | "firstContact" | "notice";

export type MailSender = "signIn" | "league";

const SENDER: Readonly<Record<MailAudience, MailSender>> = {
  signIn: "signIn",
  security: "signIn",
  firstContact: "league",
  notice: "league",
};

/**
 * One run of a sentence: the catalogue's words, each holding its own spaces, or a record's value between them. Every
 * run is folded to one line and escaped by the shell alone, so a value typed outside the league reaches neither
 * version as markup or as a line of its own.
 */
type Run = Copy | { readonly strong: string } | { readonly address: string } | { readonly url: string };

export type Sentence = Copy | readonly Run[];

/** One paragraph, its sentences in order. The first sentence of the first paragraph is the mail's hidden preview. */
export type Paragraph = readonly [Sentence, ...Sentence[]];

/** One row of the facts block. A value keeps its line breaks: a stated reason is a paragraph. */
export interface Fact {
  readonly label: Copy;
  readonly value: string;
}

/** The one button, its link printed below it. */
interface Button {
  readonly label: Copy;
  readonly href: string;
}

/** One mail as its template states it: data only, which `renderMail` turns into both versions. */
export interface Mail {
  readonly audience: MailAudience;
  /** The subject, topic first, which the heading repeats. */
  readonly subjectLine: Copy;
  /** Already through `mailOrigin`, which `mailFor` applies before any builder runs: the footer's links and the logo stand on it. */
  readonly origin: string;
  readonly paragraphs: readonly [Paragraph, ...Paragraph[]];
  /**
   * The first paragraph opens on a noun the catalogue's words begin with, such as a pairing's club names typed into the
   * lead. Without it the shell lower-cases the paragraph's first letter: a greeting closing on a comma runs on into the
   * paragraph after it, which then begins small (Duden, D 132, point 2), while the same sentence opens a page capitalised.
   */
  readonly opensOnNoun?: true;
  /**
   * The one facts block: a column of rows under the title naming them, the sign-in code, or a link a reader passes
   * on, standing alone in its box.
   */
  readonly block?: { readonly title: Copy; readonly facts: readonly Fact[] } | { readonly code: string } | { readonly link: string };
  readonly afterBlock?: readonly Paragraph[];
  readonly button?: Button;
}

export interface RenderedMail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  readonly sender: MailSender;
}

// The mail's own palette: one light design, in colours that still read where a mail app darkens it. The band and the
// button take the site's brand fill, `BRAND_SOLID`, deliberately shared, so a mail's green is the site's.
const BRAND_COLOR = "#216c2d";
const SURFACE_COLOR = "#f5f5f5";
const CARD_COLOR = "#ffffff";
const TEXT_COLOR = "#525252";
const MUTED_COLOR = "#737373";
const HEADING_COLOR = "#0a0a0a";
const RULE_COLOR = "#d4d4d4";
const ON_BRAND_COLOR = "#ffffff";

const FONT_STACK = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const BODY_TEXT = `font-size:16px;line-height:24px;color:${TEXT_COLOR};`;
const SMALL_TEXT = `font-size:14px;line-height:20px;color:${TEXT_COLOR};`;
const FOOTER_TEXT = `font-size:12px;line-height:16px;color:${TEXT_COLOR};`;
const MUTED_TEXT = `font-size:12px;line-height:16px;color:${MUTED_COLOR};`;

/** "Takt 24": every gap of the shell, in pixels. */
const GAP = {
  card: 32,
  cardPhone: 24,
  band: 20,
  headText: 16,
  paragraph: 12,
  block: 24,
  factsTitle: 8,
  factsInner: 16,
  beforeLine: 32,
  afterLine: 16,
  footer: 4,
} as const;

/**
 * The card's width, stated twice because Outlook on Windows honours neither `max-width` nor a
 * `<div>`'s padding: without the conditional table, the card reaches full width.
 */
const CARD_WIDTH = 480;

/**
 * The site's header band in one picture, the site's mark and wordmark drawn at four times this size: the
 * wordmark's face reaches no mail client as a font. Both sizes as attributes, which Outlook on Windows reads where
 * it ignores the CSS, so the picture never shows at its file's width.
 */
const LOGO = { path: "/mail/logo.png", width: 181, height: 32 } as const;

/**
 * Zeroed on every layout table: a screen reader announcing chrome as a data table is unusable, and
 * Outlook honours these attributes where it ignores the equivalent declarations.
 */
const TABLE_ATTRS = `role="presentation" cellpadding="0" cellspacing="0" border="0"`;

/**
 * The phone's padding and the full-width button, the one thing inline styles cannot state. Built from
 * constants alone: `escapeHtml` guards an HTML context, and a stylesheet is not one.
 */
const PHONE_STYLE = `<style>
      @media (max-width: ${CARD_WIDTH}px) {
        .fl-pad { padding: ${GAP.cardPhone}px !important; }
        .fl-button, .fl-button td { width: 100% !important; }
        .fl-button a { display: block !important; }
      }
    </style>`;

/** The one interpolation guard: no value is trusted, and each lands inside markup no framework is watching. */
function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

/** One line, whatever was typed: a value carrying a break would render a line the reader cannot tell from the mail's own. */
function singleLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ");
}

/**
 * The serving origin, refused rather than defaulted: `SKIP_ENV_VALIDATION` lets a build past the
 * configuration's gate, and a message composed there would carry a bare path.
 */
export function mailOrigin(raw: string): string {
  try {
    // Through `URL` rather than used as typed: a configured trailing slash or path would otherwise reach every href.
    return new URL(raw).origin;
  } catch {
    throw new Error("a message's links need an absolute origin, and the one handed to the shell is not a URL");
  }
}

function runs(sentence: Sentence): readonly Run[] {
  return typeof sentence === "string" ? [sentence] : sentence;
}

function runText(run: Run): string {
  if (typeof run === "string") return singleLine(run);
  if ("strong" in run) return singleLine(run.strong);

  return singleLine("address" in run ? run.address : run.url);
}

/** Underlined as well as coloured, because colour alone is not a link to a reader who cannot see it. */
function linkHtml(href: string, label: string, extra = ""): string {
  return `<a href="${escapeHtml(singleLine(href))}" style="color:${BRAND_COLOR};text-decoration:underline;${extra}">${escapeHtml(singleLine(label))}</a>`;
}

function runHtml(run: Run): string {
  if (typeof run === "string") return escapeHtml(singleLine(run));
  if ("strong" in run) return `<strong style="color:${HEADING_COLOR};">${escapeHtml(singleLine(run.strong))}</strong>`;
  if ("address" in run) return linkHtml(`mailto:${run.address}`, run.address);

  return linkHtml(run.url, run.url, "word-break:break-all;");
}

const sentenceText = (sentence: Sentence): string => runs(sentence).map(runText).join("");
const paragraphText = (paragraph: Paragraph): string => paragraph.map(sentenceText).join(" ");
const paragraphHtml = (paragraph: Paragraph): string => paragraph.map((sentence) => runs(sentence).map(runHtml).join("")).join(" ");

/**
 * Whether the first paragraph begins small under the greeting: it does unless the mail opens on a noun. A run that is a
 * record's value is never re-cased, so a lead opening on a club's name keeps it as stored.
 */
const opensSmall = (mail: Mail): boolean => mail.opensOnNoun !== true && typeof runs(mail.paragraphs[0][0])[0] === "string";

/** A rendered paragraph, its first letter lower-cased: escaping leaves a letter as it is, so the HTML takes it too. */
const smallFirst = (rendered: string): string => `${rendered.charAt(0).toLocaleLowerCase("de")}${rendered.slice(1)}`;

/** A fact's value as lines, every line after the first indented so none of them begins where a label does. */
const valueText = (value: string): string => value.replace(/\r\n|\r|\n/g, "\n  ");
const valueHtml = (value: string): string => escapeHtml(value).replace(/\r\n?|\n/g, "<br />");

/** The mail's hidden preview: the first sentence of its first paragraph. */
function previewBy(mail: Mail): string {
  return sentenceText(mail.paragraphs[0][0]);
}

/** The Art. 21 line, the address in it a link. */
export const OBJECTION: Sentence = SERVER_COPY.mail.objection(KONTAKT_EMAIL);

function notYou(audience: MailAudience): string | undefined {
  return audience === "notice" ? undefined : SERVER_COPY.mail.notYou[audience];
}

/** One block of the card and the gap under it; the last block of the card takes none. */
type Block = { readonly html: string; readonly gap: number };

const p = (inner: string, grade = BODY_TEXT): string => `<p style="margin:0;${grade}">${inner}</p>`;

/**
 * The paragraphs of one group, a paragraph's gap between them and a block's gap after the last; the group under the
 * greeting passes whether its first begins small.
 */
function paragraphBlocks(paragraphs: readonly Paragraph[], firstSmall = false): Block[] {
  return paragraphs.map((paragraph, index) => ({
    html: p(index === 0 && firstSmall ? smallFirst(paragraphHtml(paragraph)) : paragraphHtml(paragraph)),
    gap: index === paragraphs.length - 1 ? GAP.block : GAP.paragraph,
  }));
}

function blockHtml(block: NonNullable<Mail["block"]>): Block {
  const box = `background-color:${SURFACE_COLOR};border:1px solid ${RULE_COLOR};border-radius:8px;`;

  if ("code" in block) {
    return {
      html: `<table ${TABLE_ATTRS} width="100%" style="${box}"><tr><td align="center" style="padding:${GAP.factsInner}px;font-family:${FONT_STACK};font-size:32px;line-height:40px;letter-spacing:6px;font-weight:700;color:${HEADING_COLOR};">${escapeHtml(singleLine(block.code))}</td></tr></table>`,
      gap: GAP.headText,
    };
  }

  // The code's box, the link bold and centred as the code is, at 18 px rather than the code's 32, which a URL
  // overflows a phone at, and broken anywhere.
  if ("link" in block) {
    return {
      html: `<table ${TABLE_ATTRS} width="100%" style="${box}"><tr><td align="center" style="padding:${GAP.factsInner + 4}px ${GAP.factsInner}px;font-family:${FONT_STACK};font-size:18px;line-height:26px;font-weight:700;color:${HEADING_COLOR};">${linkHtml(block.link, block.link, "word-break:break-all;")}</td></tr></table>`,
      gap: GAP.headText,
    };
  }

  const title = `<p style="margin:0 0 ${String(GAP.factsTitle)}px;font-size:14px;line-height:20px;font-weight:700;color:${HEADING_COLOR};">${escapeHtml(singleLine(block.title))}</p>`;
  const rows = block.facts
    .map(
      ({ label, value }) =>
        `<tr><td style="padding:4px 16px 4px 0;font-family:${FONT_STACK};${SMALL_TEXT}vertical-align:top;">${escapeHtml(singleLine(label))}</td><td style="padding:4px 0;font-family:${FONT_STACK};font-size:14px;line-height:20px;color:${HEADING_COLOR};vertical-align:top;">${valueHtml(value)}</td></tr>`,
    )
    .join("");

  return {
    html: `${title}<table ${TABLE_ATTRS} width="100%" style="${box}"><tr><td style="padding:${GAP.factsInner - 4}px ${GAP.factsInner}px;"><table ${TABLE_ATTRS}>${rows}</table></td></tr></table>`,
    gap: GAP.block,
  };
}

/** The button, 44 px high (11 + 22 + 11) and full width on a phone, then its link printed to copy. */
function buttonBlocks(button: Button): Block[] {
  return [
    {
      html: `<table ${TABLE_ATTRS} class="fl-button" align="center" style="margin:0 auto;"><tr><td align="center" style="background-color:${BRAND_SOLID};border-radius:8px;"><a href="${escapeHtml(singleLine(button.href))}" style="display:inline-block;padding:11px 24px;font-family:${FONT_STACK};font-size:16px;line-height:22px;font-weight:700;color:${ON_BRAND_COLOR};text-decoration:none;">${escapeHtml(singleLine(button.label))}</a></td></tr></table>`,
      gap: GAP.paragraph,
    },
    {
      html: p(`${escapeHtml(SERVER_COPY.mail.buttonLink)}<br />${linkHtml(button.href, button.href, "word-break:break-all;")}`, SMALL_TEXT),
      gap: GAP.block,
    },
  ];
}

function legalLinks(origin: string): readonly { readonly label: string; readonly href: string }[] {
  return [
    { label: COPY.page.privacyNotice, href: `${origin}${ROUTES.privacyNotice.path()}` },
    { label: COPY.page.legalNotice, href: `${origin}${ROUTES.legalNotice.path()}` },
  ];
}

const VEREIN_ROW = lineOf([VEREIN_NAME, VEREIN_ADDRESS]);

function renderHtml(mail: Mail, subjectLine: string): string {
  const content: Block[] = [
    {
      html: `<h1 style="margin:0;font-size:24px;line-height:32px;font-weight:700;color:${HEADING_COLOR};">${escapeHtml(subjectLine)}</h1>`,
      gap: GAP.headText,
    },
    { html: p(escapeHtml(SERVER_COPY.mail.greeting)), gap: GAP.paragraph },
    ...paragraphBlocks(mail.paragraphs, opensSmall(mail)),
    ...(mail.block === undefined ? [] : [blockHtml(mail.block)]),
    ...paragraphBlocks(mail.afterBlock ?? []),
    ...(mail.button === undefined ? [] : buttonBlocks(mail.button)),
  ];
  // The gap before the footer's rule is the rule's own, whatever the last block asked for.
  const last = content.length - 1;
  const body = content.map((block, index) => (index === last ? { ...block, gap: GAP.beforeLine } : block));

  const row = notYou(mail.audience);
  const footer: Block[] = [
    { html: `<hr style="border:none;border-top:1px solid ${RULE_COLOR};margin:0;" />`, gap: GAP.afterLine },
    { html: p(escapeHtml(VEREIN_ROW), FOOTER_TEXT), gap: GAP.footer },
    {
      html: p(
        legalLinks(mail.origin)
          .map(({ label, href }) => linkHtml(href, label))
          .join(LINE_SEPARATOR),
        FOOTER_TEXT,
      ),
      gap: GAP.footer,
    },
    ...(mail.audience === "firstContact" ? [{ html: p(paragraphHtml([OBJECTION]), MUTED_TEXT), gap: GAP.footer }] : []),
    // Last, after the footer: it is not part of the message's content.
    ...(row === undefined ? [] : [{ html: p(escapeHtml(row), MUTED_TEXT), gap: 0 }]),
  ];

  const blocks = [...body, ...footer];
  const cells = blocks.map(
    ({ html, gap }, index) => `<div style="margin:0 0 ${String(index === blocks.length - 1 ? 0 : gap)}px;">${html}</div>`,
  );

  return `<!doctype html>
<html lang="${SITE_LOCALE}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(subjectLine)}</title>
    ${PHONE_STYLE}
  </head>
  <body style="margin:0;padding:0;background-color:${SURFACE_COLOR};">
    <div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:${SURFACE_COLOR};opacity:0;">${escapeHtml(previewBy(mail))}</div>
    <table ${TABLE_ATTRS} width="100%" style="background-color:${SURFACE_COLOR};">
      <tr>
        <td align="center" style="padding:24px 12px;font-family:${FONT_STACK};">
          <!--[if mso]><table ${TABLE_ATTRS} width="${String(CARD_WIDTH)}" align="center"><tr><td><![endif]-->
          <table ${TABLE_ATTRS} width="100%" align="center" lang="${SITE_LOCALE}" style="max-width:${String(CARD_WIDTH)}px;margin:0 auto;background-color:${CARD_COLOR};border-radius:12px;">
            <tr>
              <td class="fl-pad" style="background-color:${BRAND_SOLID};border-radius:12px 12px 0 0;padding:${String(GAP.band)}px ${String(GAP.card)}px;"><img src="${escapeHtml(`${mail.origin}${LOGO.path}`)}" width="${String(LOGO.width)}" height="${String(LOGO.height)}" alt="${escapeHtml(COPY.brand.name)}" style="display:block;width:${String(LOGO.width)}px;height:${String(LOGO.height)}px;border:0;outline:none;text-decoration:none;color:${ON_BRAND_COLOR};font-weight:700;" /></td>
            </tr>
            <tr>
              <td class="fl-pad" style="padding:${String(GAP.card)}px;font-family:${FONT_STACK};">
                ${cells.join("\n                ")}
              </td>
            </tr>
          </table>
          <!--[if mso]></td></tr></table><![endif]-->
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function buttonText(button: Button): string[] {
  return [`${singleLine(button.label)}: ${singleLine(button.href)}`];
}

function renderText(mail: Mail, subjectLine: string): string {
  const groups: string[][] = [
    [subjectLine],
    [SERVER_COPY.mail.greeting],
    ...mail.paragraphs.map((paragraph, index) => [
      index === 0 && opensSmall(mail) ? smallFirst(paragraphText(paragraph)) : paragraphText(paragraph),
    ]),
    ...(mail.block === undefined
      ? []
      : [
          "code" in mail.block
            ? [singleLine(mail.block.code)]
            : "link" in mail.block
              ? [singleLine(mail.block.link)]
              : [singleLine(mail.block.title), ...mail.block.facts.map(({ label, value }) => `${singleLine(label)}: ${valueText(value)}`)],
        ]),
    ...(mail.afterBlock ?? []).map((paragraph) => [paragraphText(paragraph)]),
    ...(mail.button === undefined ? [] : [buttonText(mail.button)]),
    [VEREIN_ROW, ...legalLinks(mail.origin).map(({ label, href }) => `${label}: ${href}`)],
    ...(mail.audience === "firstContact" ? [[sentenceText(OBJECTION)]] : []),
  ];
  const row = notYou(mail.audience);

  return [...groups, ...(row === undefined ? [] : [[row]])].map((group) => group.join("\n")).join("\n\n");
}

/** One mail in both versions, from the same data, with the sender its audience names. */
export function renderMail(mail: Mail): RenderedMail {
  // One line: a break in a subject is a header injection.
  const subjectLine = singleLine(mail.subjectLine);

  return { subject: subjectLine, html: renderHtml(mail, subjectLine), text: renderText(mail, subjectLine), sender: SENDER[mail.audience] };
}

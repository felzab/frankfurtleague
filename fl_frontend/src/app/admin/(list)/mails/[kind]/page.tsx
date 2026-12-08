import { notFound } from "next/navigation";

import { frontend_config } from "@/core/config";
import { lineOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";
import { renderMail, sentenceText } from "@/core/mail/emailShell";
import { mailFor } from "@/core/mail/mailKinds";
import { MAIL_SAMPLES } from "@/core/mail/samples";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { filterValue } from "@/kit/filterValue";
import { MailPreview } from "@/kit/MailPreview";
import { ReadPage } from "@/kit/ReadPage";
import { runAdminRead } from "@/shared/utils/adminRead";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import type { Mail } from "@/core/mail/emailShell";
import type { ReadRecord } from "@/kit/ReadPage";
import type { Metadata } from "next";

type Props = PageProps<"/admin/mails/[kind]">;

type MailKind = keyof typeof MAIL_SAMPLES;

const WORDS = SERVER_COPY.adminMails;

const CASE = "case";

/** A grant's copy to the person it names, whose subject and lead are the holders' copy's. */
const NAMED_COPY = "granted_named";

const isMailKind = (kind: string): kind is MailKind => Object.hasOwn(MAIL_SAMPLES, kind);

/** The kind the address names, judged first, so a person with no rights meets the turn-away for any address. */
function findKind(params: Props["params"]): Promise<MailKind | null> {
  return runAdminRead(async () => {
    const { kind } = await params;
    return isMailKind(kind) ? kind : null;
  });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(findKind(params), (kind) => pageMetadata(ROUTES.adminMail, ROUTES.adminMail.path(kind), { title: WORDS.kind[kind].name }));
}

type Case = { readonly id: string; readonly mail: Mail };

/** Every case of one kind through the builder that sends it. */
function casesOf<A extends MailKind>(kind: A): readonly [Case, ...Case[]] {
  const [first, ...rest] = MAIL_SAMPLES[kind].cases;
  const built = ({ key, data, ...handout }: typeof first): Case => ({
    id: key,
    mail: mailFor(kind, data, { ...handout, origin: frontend_config.AUTH_URL }),
  });
  return [built(first), ...rest.map(built)];
}

/** A case by its subject, or by its lead where another case of its kind shares the subject. */
function optionOf({ id, mail }: Case, cases: readonly Case[]) {
  const subject = mail.subjectLine;
  if (id === NAMED_COPY) return { id, label: { record: lineOf([subject, WORDS.toNamedAddress]) } };
  const shared = cases.some((other) => other.id !== id && other.id !== NAMED_COPY && other.mail.subjectLine === subject);
  return { id, label: shared ? { record: sentenceText(mail.paragraphs[0][0]) } : subject };
}

async function readRecord({ params, searchParams }: Props): Promise<ReadRecord> {
  const kind = await findKind(params);
  if (kind === null) notFound();
  const { name, occasion, recipients } = WORDS.kind[kind];
  const cases = casesOf(kind);
  const named = filterValue((await searchParams)[CASE], cases);
  const chosen = cases.find(({ id }) => id === named) ?? cases[0];
  const { subject, html } = renderMail(chosen.mail);
  return {
    title: name,
    groups: [
      {
        title: COPY.shared.email,
        kind: "facts",
        facts: [
          { label: WORDS.occasion, value: occasion },
          { label: WORDS.recipients, value: recipients },
          { label: WORDS.subject, value: { record: subject } },
        ],
      },
      {
        title: COPY.shared.preview,
        kind: "drawn",
        content: (
          <MailPreview
            title={{ record: subject }}
            html={html}
            {...(cases.length === 1
              ? {}
              : { cases: { name: CASE, label: WORDS.case, options: cases.map((entry) => optionOf(entry, cases)), value: chosen.id } })}
          />
        ),
      },
    ],
  };
}

export default function MailPage(props: Props) {
  return (
    <ReadPage
      scope="area"
      record={readRecord(props)}
    />
  );
}

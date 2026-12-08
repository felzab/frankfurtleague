import { SITE_LOCALE } from "@/core/brand";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { MAIL_SAMPLES } from "@/core/mail/samples";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { CardActRow } from "@/kit/Card";
import { CardFold } from "@/kit/CardFold";
import { EmptyBox } from "@/kit/EmptyState";
import { filterValue } from "@/kit/filterValue";
import { CardStacks, ListPage } from "@/kit/ListPage";
import { SearchStatus } from "@/kit/ListTable";
import { runAdminRead } from "@/shared/utils/adminRead";
import { pageMetadata } from "@/shared/utils/metadata";

import type { Copy } from "@/core/copy";
import type { Role } from "@/core/roles";

type Props = PageProps<"/admin/mails">;

type MailKind = keyof typeof MAIL_SAMPLES;

type MailGroup = (typeof MAIL_SAMPLES)[MailKind]["group"];

const WORDS = SERVER_COPY.adminMails;

export const metadata = pageMetadata(ROUTES.adminMails);

const SEARCH = "q";

const GROUP_TITLE: Readonly<Record<MailGroup, Copy>> = {
  saisonsAndSpiele: ADMIN_COPY.group.saisonsAndSpiele,
  bewerbungen: ROUTES.adminBewerbungen.title,
  teams: ROUTES.adminTeams.title,
  accessAndPrivacy: ADMIN_COPY.group.accessAndPrivacy,
};

const ROLE_OPTIONS: ReadonlyArray<{ id: Role["kind"]; label: Copy }> = [
  { id: "kontakt", label: COPY.team.kontakte },
  { id: "schiedsrichter", label: COPY.shared.schiedsrichter },
  { id: "spieler", label: COPY.shared.spieler },
  { id: "administration", label: COPY.shared.administration },
];

// Every Funktion gets some mail, so a search alone can empty the list.
const EMPTY = { kind: "search", plural: ROUTES.adminMails.title } as const;

const KINDS = Object.keys(MAIL_SAMPLES) as MailKind[];

/** One spelling of what is searched and what is typed, a no-break space among them being a space. */
const plain = (text: string) => text.normalize("NFKC").toLocaleLowerCase(SITE_LOCALE);

function kindsFound(q: string, role: Role["kind"] | null): readonly MailKind[] {
  const wanted = plain(q);
  return KINDS.filter((kind) => {
    const { name, occasion, recipients } = WORDS.kind[kind];
    return (
      (role === null || MAIL_SAMPLES[kind].roles.includes(role)) && [name, occasion, recipients].some((words) => plain(words).includes(wanted))
    );
  });
}

function cardOf(group: MailGroup, found: readonly MailKind[]) {
  const kinds = found.filter((kind) => MAIL_SAMPLES[kind].group === group);
  if (kinds.length === 0) return [];
  return [
    <CardFold
      // Named by its hits too, so a card folded by hand opens again once a search changes them.
      key={[group, ...kinds].join(" ")}
      title={GROUP_TITLE[group]}
      count={kinds.length}
      open>
      {kinds.map((kind) => (
        <CardActRow
          key={kind}
          href={ROUTES.adminMail.path(kind)}
          name={WORDS.kind[kind].name}
          line={WORDS.kind[kind].occasion}
          secondLine={WORDS.kind[kind].recipients}
        />
      ))}
    </CardFold>,
  ];
}

/** The search and the filter stand in the address, so a reload and a shared link keep them. */
export default async function MailsPage({ searchParams }: Props) {
  const named = await runAdminRead(() => searchParams);
  const typed = named[SEARCH];
  const q = (Array.isArray(typed) ? typed[0] : typed)?.trim() ?? "";
  const role = filterValue(named.role, ROLE_OPTIONS);
  const found = kindsFound(q, role);
  return (
    <ListPage
      head={{ scope: "area", title: { route: "adminMails" } }}
      filters={Promise.resolve([
        { name: "role", label: WORDS.recipients, all: SERVER_COPY.saison.filter.all, options: ROLE_OPTIONS, value: role },
      ])}
      list={{
        kind: "drawn",
        search: { label: COPY.shared.search(ROUTES.adminMails.title), address: { name: SEARCH, value: q } },
        content: Promise.resolve(
          <>
            {found.length === 0 ? (
              <EmptyBox {...EMPTY} />
            ) : (
              <CardStacks
                left={[...cardOf("saisonsAndSpiele", found), ...cardOf("bewerbungen", found)]}
                right={[...cardOf("teams", found), ...cardOf("accessAndPrivacy", found)]}
              />
            )}
            <SearchStatus
              count={found.length}
              empty={EMPTY}
              served={q}
            />
          </>,
        ),
      }}
    />
  );
}

import { Callout } from "./Callout";
import { CopyButton } from "./CopyButton";
import { Dialog } from "./Dialog";
import { actLabel } from "./dialogAct";
import { ActScope } from "./DialogOverlay";
import { Filters } from "./Filters";
import { Link } from "./Link";
import { ListQueryScope, ListSearchField } from "./ListTable";
import { RailPage } from "./RailFrame";
import { ToolbarMenu } from "./ToolbarMenu";
import { tv } from "./tv";

import type { Copy } from "@/core/copy";
import type { Route } from "next";
import type { ComponentProps, ReactNode } from "react";
import type { CalloutProps } from "./Callout";
import type { DialogAct } from "./dialogAct";
import type { Filter } from "./Filters";
import type { ListSearch } from "./ListTable";
import type { RailPageHead } from "./RailFrame";

/**
 * A record created where its list shows, locked on its trigger rather than the dialog's send, the lock omitted from each
 * of `DialogAct`'s two shapes so a touched act still demands its dry run.
 */
export type ListCreate = DialogAct extends infer Act ? (Act extends DialogAct ? Omit<Act, "locked"> & { locked?: Copy } : never) : never;

type SplitCreate = ListCreate & { more?: readonly ListCreate[] };

/**
 * An act at the toolbar row's end, its button opening the dialog over the list: the create act, or as `side` the second
 * act before it, a secondary button.
 */
function ToolbarAct({ act: { locked, ...act }, side = false }: { act: ListCreate; side?: boolean }) {
  return (
    <Dialog
      {...act}
      trigger={{
        variant: side ? "secondary" : "primary",
        ...(side ? {} : { leadingIcon: "create" }),
        label: actLabel(act.act),
        locked,
      }}
    />
  );
}

/** The create act, a menu beside it where the list creates more than one kind. */
function CreateAct({ more, ...main }: SplitCreate) {
  return more === undefined ? (
    <ToolbarAct act={main} />
  ) : (
    <ToolbarMenu
      main={main}
      more={more}
    />
  );
}

/**
 * The toolbar's row, its parts lined up by their bottoms, since a filter's label stands over its field and centring
 * would lift the search field by half the label's line.
 */
const toolbarRow = tv({ base: "flex flex-wrap items-end gap-3" });

function ToolbarActs({ children }: { children: ReactNode }) {
  return <div className="ms-auto flex flex-wrap items-center justify-end gap-3">{children}</div>;
}

/** The list template: one toolbar row of search, filters and acts over the list, the kit's block the page draws it with. */
export function ListPage({
  head,
  callout,
  count,
  search,
  filters,
  copy,
  side,
  create,
  link,
  children,
}: {
  head: RailPageHead;
  /** A box under the title saying a state or where to turn, `null` where the read calls for none. */
  callout?: CalloutProps | null;
  /** A count the list is held to, such as a squad against its cap, at the toolbar row's start. */
  count?: Copy;
  /** The search field, where the list is long enough that typing beats scrolling and its block searches. */
  search?: ListSearch;
  filters?: ReadonlyArray<Filter>;
  /** A text of the list as a whole to hand on, such as a team's registration link, `null` where there is none to copy. */
  copy?: ComponentProps<typeof CopyButton> | null;
  /**
   * A second act on the list as a whole, a secondary button before the create act, such as Administratoren's handover:
   * shown to every reader, locked with its reason for one it does not serve.
   */
  side?: ListCreate;
  /** A record created where its list shows, and beside it what else is: the create button's menu. */
  create?: SplitCreate;
  /** A page acting on the list as a whole, such as the Sammel-Zusage, its address `null` where the list holds nothing for it. */
  link?: { label: Copy; href: Route | null };
  children: ReactNode;
}) {
  const hasToolbar = [count, search, filters, copy, side, create, link].some((part) => part !== undefined);
  return (
    <RailPage {...head}>
      {/* A list searched on the server opens on the search its address holds. */}
      <ListQueryScope initial={search?.address?.value}>
        {/* A row's act that removes its row leaves the focus on the list's first control, the toolbar's where it has one. */}
        <ActScope>
          {callout != null && <Callout {...callout} />}
          {/* One toolbar row: the search at a reading width, the filters beside it, the create act at the row's
            end; on a phone the search keeps the width and the buttons share the next line. */}
          {hasToolbar && (
            <div className={toolbarRow()}>
              {/* At the height of the search field beside it. */}
              {count !== undefined && <p className="flex h-8 items-center font-numeric text-sm text-fg-muted pointer-coarse:h-10">{count}</p>}
              {search !== undefined && <ListSearchField {...search} />}
              {filters !== undefined && <Filters filters={filters} />}
              {(copy !== undefined || side !== undefined || create !== undefined) && (
                <ToolbarActs>
                  {copy != null && <CopyButton {...copy} />}
                  {side !== undefined && (
                    <ToolbarAct
                      act={side}
                      side
                    />
                  )}
                  {create !== undefined && <CreateAct {...create} />}
                </ToolbarActs>
              )}
              {link !== undefined && link.href !== null && (
                <div className="ms-auto">
                  <Link
                    href={link.href}
                    placement="button"
                    look="secondary"
                    label={link.label}
                  />
                </div>
              )}
            </div>
          )}
          {children}
        </ActScope>
      </ListQueryScope>
    </RailPage>
  );
}

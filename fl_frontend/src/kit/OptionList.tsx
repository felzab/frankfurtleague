"use client";

import { useContext } from "react";

import { Button } from "react-aria-components/Button";
import { Collection } from "react-aria-components/Collection";
import { ListBox, ListBoxItem } from "react-aria-components/ListBox";
import { Popover } from "react-aria-components/Popover";
import { SelectStateContext } from "react-aria-components/Select";
import { Separator } from "react-aria-components/Separator";
import { Text } from "react-aria-components/Text";

import { textOf } from "@/core/copy";

import { AddressWords, addressWords, isAddress } from "./AddressWords";
import { menuItem, messageLine, optionFace } from "./fieldStyles";
import { hoverLook } from "./hoverStyles";
import { Icon } from "./Icon";
import { entryMark, menuPopover } from "./menuStyles";

import type { Copy, Words } from "@/core/copy";
import type { AddressText } from "./AddressWords";

/**
 * One choice of a select or a combo box, one that cannot be made staying in the list disabled, and a colour's `swatch`
 * standing before its label, so the colour never carries the meaning alone.
 */
export type Option = { id: string; label: Words | AddressText; swatch?: `#${string}` } & (
  { isDisabled?: false; note?: never } | { isDisabled: true; note?: Copy }
);

/**
 * An act that leaves the field's value as it was: a combo box's, such as „Spielort anlegen“, an entry of its list; a
 * select's a button after the list, so no key stepping or typing through a closed select's choices runs it.
 */
type ActEntry = { label: Copy; typed: string; onAction: () => void } | { label: Copy; onAction: () => void };

/** A select's act, which closes the select as it runs, as a choice would. */
function SelectAct({ label, onAction }: { label: Copy; onAction: () => void }) {
  const state = useContext(SelectStateContext);
  return (
    <div className="px-1 pb-1">
      <Separator className="mb-1 border-t border-border" />
      <Button
        data-kit-focus="inset"
        onPress={() => {
          state?.close();
          onAction();
        }}
        className={`${menuItem({ class: "w-full" })} ${hoverLook({ host: "aria" })}`}>
        {label}
      </Button>
    </div>
  );
}

/** The menu of choices under a select or a combo box, as wide as its longest choice and never narrower than its field. */
export function OptionList({ options, empty, act }: { options: readonly Option[]; empty?: Copy; act?: ActEntry }) {
  return (
    <Popover
      data-kit-focus
      offset={4}
      className={menuPopover({ fit: "content", class: "flex flex-col overflow-hidden p-0" })}>
      <ListBox
        data-kit-focus
        // The list scrolls, never its pop-up: React Aria scrolls an option into view in the list alone, and moves the page
        // for one still cut off, which closes the list.
        className="min-h-0 overflow-auto p-1"
        // React Aria's own empty row, outside the collection, so no press or key can choose it and it posts nothing.
        renderEmptyState={
          empty === undefined
            ? undefined
            : () => (
                <span className="flex min-h-8 items-center px-3 text-sm text-fg-muted pointer-coarse:min-h-10 pointer-coarse:text-base">
                  {empty}
                </span>
              )
        }>
        <Collection items={options}>
          {(option) => {
            const address = isAddress(option.label);
            return (
              <ListBoxItem
                data-kit-focus="option"
                id={option.id}
                textValue={textOf(option.label)}
                isDisabled={option.isDisabled}
                // An entry that can take a second line, a note or a wrapped address, keeps the room a one-line entry's height
                // leaves, so its lines sit nearer one another than the next entry.
                className={`${menuItem({ class: option.note === undefined && !address ? undefined : "py-1.5 pointer-coarse:py-2" })} ${entryMark({ mark: "chosen" })}`}>
                {({ isSelected }) => (
                  <>
                    <span className="flex min-w-0 items-center gap-2">
                      {option.swatch !== undefined && (
                        <span
                          aria-hidden
                          // The colour is the record's data, one of many, so it is painted inline rather than named as a
                          // class; the ring gives a white swatch its edge on the light ground and a black one on the dark.
                          className={optionFace({ class: "size-4 shrink-0 rounded-full inset-ring inset-ring-border-control" })}
                          style={{ backgroundColor: option.swatch }}
                        />
                      )}
                      <span className="flex min-w-0 flex-col">
                        {address ? (
                          <Text
                            slot="label"
                            className={optionFace({ class: addressWords() })}>
                            <AddressWords address={textOf(option.label)} />
                          </Text>
                        ) : (
                          <Text
                            slot="label"
                            className={optionFace({ class: "truncate" })}>
                            {textOf(option.label)}
                          </Text>
                        )}
                        {option.note !== undefined && (
                          <Text
                            slot="description"
                            className={messageLine({ tone: "description", width: "words" })}>
                            {option.note}
                          </Text>
                        )}
                      </span>
                    </span>
                    {isSelected && (
                      <Icon
                        glyph="check"
                        size={16}
                      />
                    )}
                  </>
                )}
              </ListBoxItem>
            );
          }}
        </Collection>
        {act !== undefined && "typed" in act && (
          <>
            <Separator className="my-1 border-t border-border first:hidden" />
            <ListBoxItem
              data-kit-focus="option"
              // React Aria's filter reads an entry's text alone; holding what is typed, as React Aria's own create
              // action names it, the entry matches every text while no option of the same name does.
              textValue={`${act.label} ${act.typed}`}
              onAction={act.onAction}
              className={menuItem()}>
              {act.label}
            </ListBoxItem>
          </>
        )}
      </ListBox>
      {act !== undefined && !("typed" in act) && <SelectAct {...act} />}
    </Popover>
  );
}

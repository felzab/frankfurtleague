import { expect } from "@playwright/test";

import type { Locator, Page } from "@playwright/test";

/**
 * Types into a box tapped first, since React hydrates what a press lands on during the press, and the click waits out
 * the `inert` every kit field stands in until the page's code runs.
 */
export async function typeInto(box: Locator, value: string): Promise<void> {
  await box.click();
  await box.fill(value);
}

/**
 * Waits until `overlay`, a dialog, a sheet or a pop-over React Aria draws, has entered, the one state a journey presses
 * inside one. A press on a control still moving fails Playwright's stability check, and its retry scrolls the control
 * into view: that carries a rising sheet back down its scroller, which React Aria's `Sheet` closes once the viewport has
 * lost it, and closes a combo box's list, which React Aria closes on a scroll. A finger scrolls nothing by pressing, so
 * no person meets either. Entered is all of:
 * - no `[data-entering]` on the overlay or an ancestor: React Aria's documented entry state, which its `ModalOverlay`,
 *   `Modal`, `Popover` and `Sheet` carry while their entry runs;
 * - any part of it in the viewport (Playwright's `toBeInViewport`): React Aria mounts an overlay a frame or two before
 *   its entry starts (`runAfterKeyboard` in its `Modal` and `Popover`), a bottom sheet still below the screen then, with
 *   no `[data-entering]` yet. Not the whole of it, since a tall form's dialog scrolls inside its box on a phone.
 */
async function settled(overlay: Locator): Promise<void> {
  await expect(overlay.and(overlay.page().locator(":not([data-entering], [data-entering] *)"))).toBeInViewport();
}

/**
 * Waits until `dialog` has entered and holds the focus, the two apart: a dialog's own focus waits for its entry, but a
 * child focused as it mounts, as a menu is, takes it at once.
 */
async function entered(dialog: Locator): Promise<void> {
  await settled(dialog.and(dialog.page().locator(":focus-within")));
}

/**
 * A dialog named `name`, or the one dialog standing, once it has entered, by a locator of the dialog's alone, so it also
 * says when the dialog has gone.
 */
export async function enteredDialog(page: Page, name?: string): Promise<Locator> {
  const dialog = page.getByRole("dialog", name === undefined ? {} : { name });
  await entered(dialog);
  return dialog;
}

/**
 * The question `name` asks before an act runs, once it has entered, found by its name since the toast an act answers in
 * is an `alertdialog` too.
 */
export async function enteredQuestion(page: Page, name: string): Promise<Locator> {
  const question = page.getByRole("alertdialog", { name });
  await entered(question);
  return question;
}

/** The toast an act answers with, by its title. It never takes the focus and is read where it stands, so it is no overlay to wait on. */
export function toast(page: Page, title: string): Locator {
  return page.getByRole("alertdialog", { name: title });
}

export async function expectNoDialog(page: Page): Promise<void> {
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/**
 * The open combo box's options, those named `name` where it is given, once its pop-over has entered, which React Aria
 * makes non-modal: no dialog, and never holding the focus, which stays in the box.
 */
export async function comboOptions(page: Page, name?: string): Promise<Locator> {
  const list = page.getByRole("listbox");
  await settled(list);
  return list.getByRole("option", name === undefined ? {} : { name, exact: true });
}

/**
 * The open menu's entries, those named `name` where it is given, once its dialog has entered: the kit's `Menu` stands
 * in a pop-over on a desktop and in a sheet on a phone, a dialog either way, and its list takes the focus as it mounts.
 */
export async function menuEntries(page: Page, name?: string): Promise<Locator> {
  const menu = page.getByRole("dialog").filter({ has: page.getByRole("menu") });
  await entered(menu);
  return menu.getByRole("menuitem", name === undefined ? {} : { name, exact: true });
}

/** The pupils the open list of a line-up's spot offers, once it has entered: a pop-over on a desktop and a sheet on a phone, a dialog either way. */
export async function spotPupils(page: Page): Promise<Locator> {
  const list = page.getByRole("dialog").filter({ has: page.getByRole("listbox") });
  await entered(list);
  return list.getByRole("option");
}

/**
 * Presses `option` in the select `label` names inside `scope`, as far as its pop-over gone, which covers the page until
 * then; the select's name is its value, then its label, so it starts on the label only while it holds no value.
 */
export async function choose(page: Page, scope: Locator, label: RegExp, option: string | RegExp): Promise<void> {
  await scope.getByRole("button", { name: label }).click();
  const list = page.getByRole("dialog").filter({ has: page.getByRole("listbox") });
  await entered(list);
  await list.getByRole("option", { name: option, exact: true }).click();
  await expect(list).toBeHidden();
}

/**
 * Presses a row's act by its name: a decision's act is a button at every width, and a side act a button where the list's
 * box is 42 rem wide or more and an entry of the row's „Mehr“ menu where it is narrower.
 */
export async function pressRowAct(row: Locator, name: string): Promise<void> {
  const button = row.getByRole("button", { name, exact: true });
  const more = row.getByRole("button", { name: "Mehr", exact: true });
  await expect(button.or(more)).toBeVisible();
  if (await button.isVisible()) {
    await button.click();
    return;
  }
  await more.click();
  await (await menuEntries(row.page(), name)).click();
}

/** A page's box under `title`: a box carries its title as a heading, and no landmark. */
export function box(page: Page, title: string): Locator {
  return page.getByRole("main").locator("section", { has: page.getByRole("heading", { name: title, exact: true }) });
}

/**
 * The label holding a control of `role`, the place to press since React Aria clips the input to nothing; `has` is
 * queried inside each label, so its locator starts at the page, never at `scope`.
 */
export function labelOf(scope: Locator, role: "radio", name?: string): Locator {
  return scope.locator("label").filter({ has: scope.page().getByRole(role, name === undefined ? {} : { name, exact: true }) });
}

/**
 * A row's chip by its words: a list with a „Stand“ column draws it after the row's name and in the column, and the
 * list's width shows one of the two.
 */
export function chip(row: Locator, words: string): Locator {
  return row.getByText(words, { exact: true }).filter({ visible: true });
}

/**
 * Whether the document, or the box any table scrolls in, scrolls sideways, which no page may: the kit's `Table` scrolls
 * in a box of its own, which a name that stops wrapping widens rather than the document.
 */
export function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() =>
    [document.documentElement, ...Array.from(document.querySelectorAll("table"), (table) => table.parentElement)].some(
      (box) => box !== null && box.scrollWidth > box.clientWidth,
    ),
  );
}

/** A fact's value, the definition after its term, found by place since ARIA prohibits naming either. */
export function valueOf(scope: Locator, term: string): Locator {
  return scope
    .getByRole("term")
    .filter({ hasText: new RegExp(`^${term}$`) })
    .locator("xpath=following-sibling::dd[1]");
}

/** An editor's save bar, a landmark of its own named by its act, so its lines are read inside it. */
export function saveBar(page: Page): Locator {
  return page.getByRole("region", { name: "Speichern" });
}

/** Presses the save bar's „Speichern“, as far as the bar saying it saved. */
export async function save(page: Page): Promise<void> {
  const bar = saveBar(page);
  await bar.getByRole("button", { name: "Speichern" }).click();
  await expect(bar.getByText("Gespeichert", { exact: true })).toBeVisible();
}

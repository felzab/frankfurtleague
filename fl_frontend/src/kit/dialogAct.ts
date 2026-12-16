import { COPY } from "@/core/copy/shared";

import type { ActionAnswer, DryRunAction } from "@/core/action";
import type { BoxRules } from "@/core/boxRules";
import type { Copy, Verb, Words } from "@/core/copy";
import type { Route } from "next";
import type { ReactElement, ReactNode } from "react";
import type { ConfirmQuestion, Tone } from "./ConfirmDialog";
import type { Fact } from "./Facts";

/**
 * A dialog's act, kept apart from the client dialog, whose every export a server page drawing the trigger would receive
 * as a reference it cannot call.
 */

/** The act ending the record a dialog edits, such as a squad row's „Austragen“, in a part of its own above the footer. */
export type DialogDanger = {
  name: Copy;
  /**
   * The question its button opens over the dialog, which asks no passkey touch, since the dialog's own modal under it
   * would stand and make the prompt inert.
   */
  confirm: Omit<ConfirmQuestion, "onConfirm" | "touch"> & {
    /** Does the act, answering whether it was done, which closes the dialog under the question. */
    onConfirm: () => Promise<ActionAnswer<unknown>>;
    touch?: never;
  };
};

/**
 * A verb the catalogue words an act's toast for, as done, since the act's question or dialog has closed when it
 * answers.
 */
export type DoneVerb = keyof typeof COPY.shared.toast.done;

/** The verb, with its object where the verb alone does not say what it acts on („Spielort anlegen“). */
export type ActWords<V extends Verb> = { verb: V; object?: Copy };

/**
 * The server action doing a dialog's act and, behind the passkey touch, the address the page was drawn for; a touched
 * act's dry run goes first with the dialog standing, which closes only once it passes.
 */
type DialogRun =
  | {
      run: (formData: FormData) => Promise<ActionAnswer<unknown>>;
      touch?: never;
      /** Where the done act leads: the list as it shows a record just made that the list as it stands would hide. */
      leadsTo?: Route;
    }
  | { run: DryRunAction<FormData>; touch: { holder: string }; leadsTo?: never };

/** A dialog's act, whatever opens it: its title, its verb, the action doing it and its inputs. */
export type DialogAct<T extends Tone = Tone> = DialogRun & {
  /** What the dialog is about: the act in the catalogue's words, or the record a small record's dialog edits, by its name. */
  title: Words;
  /** The act, whose verb names the dialog's button and words its toast once done. */
  act: ActWords<DoneVerb>;
  children: ReactNode;
  /** What the browser's pass holds the inputs to: the act's lane's rules, read on the server. */
  rules: BoxRules;
  /** The record the act is about, posted beside the inputs under these names, as a mailed form carries its key. */
  carry?: Readonly<Record<string, string>>;
  /** One line under the title naming what the inputs are about, such as the seat a person is written into. */
  lead?: Words;
  /** One sentence after the inputs: what the act does, as a question's `consequence` says. */
  consequence?: Copy;
  /** What that sentence rests on, under it, as a question's `facts`. */
  facts?: ReadonlyArray<Fact>;
  /** The kit's `MailRow`, where the act mails. */
  mail?: ReactElement;
  /** The bot check's widget, standing before the acts, where anybody may send the act. */
  check?: ReactNode;
  /** `danger` for an act taking a record out of something, as a danger box's question names its verb's tone. */
  tone?: T;
  /** Why the act cannot run on the record as it stands: its button answers a press with it, and the form sends nothing. */
  locked?: Copy;
  /**
   * The act ending the record the dialog's inputs edit, beside the dialog's own: a client page's, since its question's
   * act is a function, which cannot cross from the server.
   */
  danger?: DialogDanger;
};

/** The act's label, on the dialog's own button and on a trigger naming the same act. */
export function actLabel({ verb, object }: ActWords<Verb>): Copy {
  return object === undefined ? COPY.shared.verb[verb] : COPY.shared.withObject(object, verb);
}

"use client";

import { useRef, useState, useTransition } from "react";

import { FileTrigger } from "react-aria-components/FileTrigger";

import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";

import { Button } from "./Button";
import { cardSurface } from "./cardStyles";
import { ConfirmDialog } from "./ConfirmDialog";
import { Dialog } from "./Dialog";
import { ActScope } from "./DialogOverlay";
import { FormFooter } from "./FormFooter";
import { Link } from "./Link";
import { Picture, pictureFrame } from "./Picture";
import { boxHead, SectionTitle } from "./Section";
import { PICTURE_TYPES, shrinkPicture } from "./shrinkPicture";
import { appToast } from "./Toast";
import { tv } from "./tv";

import type { ActionAnswer } from "@/core/action";
import type { Copy } from "@/core/copy";
import type { IconName } from "./Icon";
import type { ShrunkPicture } from "./shrinkPicture";

/** A button opening the device's own picker, busy until `onPick` settles. */
export function PictureFileButton({
  label,
  leadingIcon,
  several = false,
  isLocked = false,
  onPick,
}: {
  label: Copy;
  leadingIcon?: IconName;
  several?: boolean;
  /** Closed for a reason its box already says. */
  isLocked?: boolean;
  onPick: (files: readonly File[]) => Promise<void>;
}) {
  const [isBusy, startPick] = useTransition();
  const button = (
    <Button
      variant="secondary"
      label={label}
      leadingIcon={leadingIcon}
      isBusy={isBusy}
      locked={isLocked || undefined}
    />
  );
  // The trigger opens the picker on any press, a locked button's included.
  if (isLocked) return button;
  return (
    <FileTrigger
      acceptedFileTypes={PICTURE_TYPES}
      allowsMultiple={several}
      onSelect={(files) => {
        // Copied, since the browser empties its list at the next pick.
        const picked = [...(files ?? [])];
        if (picked.length > 0) startPick(() => onPick(picked));
      }}>
      {button}
    </FileTrigger>
  );
}

const preview = tv({
  base: "[&>canvas]:size-full",
  variants: {
    // As the server stores each: a photo cut to fill its circle, a logo whole on white.
    kind: { spieler: "[&>canvas]:object-cover", team: "bg-bg-logo [&>canvas]:object-contain" },
  },
});

type Act = (formData: FormData) => Promise<ActionAnswer>;

const NOUN = { spieler: COPY.shared.photo, team: COPY.shared.logo };
const NO_RULES = {};

/** The box in which a person changes their own photo, or a team's contact person the club's logo. */
export function PictureBox({
  kind,
  description,
  picture,
  withheld,
  upload,
  remove,
  carry = {},
}: {
  kind: "spieler" | "team";
  description: Copy;
  /** The standing picture, `hidden` while a report on it is open, which keeps it from being replaced. */
  picture: { id: string; hidden: boolean } | null;
  /** Why no picture shows whatever is uploaded, `closed` where none may be uploaded either. */
  withheld?: { reason: Copy; closed?: true };
  /** A server action, which reads the JPEG under `picture`. */
  upload: Act;
  remove: Act;
  /** What both acts post beside it, such as the club's id. */
  carry?: Readonly<Record<string, string>>;
}) {
  const [chosen, setChosen] = useState<ShrunkPicture | null>(null);
  const [isOpen, setOpen] = useState(false);
  const part = useRef<HTMLElement>(null);
  const noun = NOUN[kind];
  const isHidden = picture?.hidden === true;
  const line = isHidden ? COPY.shared.state.hidden : withheld?.reason;
  const [before, terms, after] = COPY.shared.termsLine({ href: ROUTES.terms.path(), label: COPY.page.terms });
  const slots = boxHead({ ruled: true });

  const pick = async ([file]: readonly File[]) => {
    if (file === undefined) return;
    const shrunk = await shrinkPicture(file).catch(() => null);
    if (shrunk === null) {
      appToast("danger", COPY.shared.failure.unexpected);
      return;
    }
    setChosen(shrunk);
    setOpen(true);
  };

  return (
    // The removal takes its own button with it, so the focus goes to the box's upload.
    <ActScope box={part}>
      <section
        ref={part}
        className={cardSurface({ class: "overflow-hidden" })}>
        <div className={slots.head()}>
          <SectionTitle text={noun} />
          <p className="text-sm text-fg-muted">{description}</p>
        </div>
        <div className={slots.content({ class: "flex items-center gap-4" })}>
          <Picture
            kind={kind}
            size={64}
            id={picture?.id ?? null}
            view="own"
            dimmed={picture !== null && line !== undefined}
          />
          {line !== undefined && <p className="text-sm text-fg-muted">{line}</p>}
        </div>
        <FormFooter
          place="strip"
          status={null}>
          {picture !== null && (
            <ConfirmDialog
              question={{ verb: "remove", subject: noun, tone: "danger" }}
              onConfirm={() => {
                const formData = new FormData();
                for (const [name, value] of Object.entries(carry)) formData.set(name, value);
                return remove(formData);
              }}
              trigger={{ label: COPY.shared.verb.remove }}
            />
          )}
          <PictureFileButton
            label={COPY.shared.withObject(noun, picture === null ? "upload" : "replace")}
            isLocked={isHidden || withheld?.closed === true}
            onPick={pick}
          />
        </FormFooter>
        <Dialog
          title={COPY.shared.withObject(noun, "upload")}
          act={{ verb: "upload" }}
          run={(formData) => {
            if (chosen !== null) formData.set("picture", chosen.jpeg, "picture.jpg");
            return upload(formData);
          }}
          rules={NO_RULES}
          carry={carry}
          open={{ isOpen, onOpenChange: setOpen }}>
          <div
            // React draws nothing inside, so the shrunk canvas itself stands here: the page's policy refuses a `blob:` image.
            ref={(frame) => {
              if (chosen !== null) frame?.replaceChildren(chosen.canvas);
            }}
            className={pictureFrame({ kind, size: 96, class: preview({ kind }) })}
          />
          <p className="text-sm text-fg-muted">
            {before}
            <Link
              href={terms.href}
              placement="text"
              newTab
              label={terms.label}
            />
            {after}
          </p>
        </Dialog>
      </section>
    </ActScope>
  );
}

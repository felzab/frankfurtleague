"use client";

import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";

import { Button as AriaButton } from "react-aria-components/Button";

import { COPY } from "@/core/copy/shared";

import { BlockBox } from "./BlockBox";
import { Button } from "./Button";
import { ConfirmDialog } from "./ConfirmDialog";
import { EmptyState } from "./EmptyState";
import { FormFooter } from "./FormFooter";
import { hoverLook } from "./hoverStyles";
import { pictureAddress } from "./Picture";
import { PictureFileButton, pictureForm } from "./PictureBox";
import { PictureViewer } from "./PictureViewer";
import { shrinkPicture } from "./shrinkPicture";
import { toastAnswer } from "./Toast";
import { tv } from "./tv";
import { answering, statusOf } from "./useFormAction";

import type { ActionAnswer } from "@/core/action";
import type { ReactNode } from "react";
import type { Carried, PictureAct } from "./PictureBox";
import type { ViewedPicture } from "./PictureViewer";

const tiles = tv({
  slots: {
    root: "grid grid-cols-2 gap-2",
    // `content-visibility`, since Chromium otherwise loads every lazy tile while the reader is still far above them.
    tile: "relative block aspect-4/3 w-full overflow-hidden rounded-lg border border-border bg-bg-card [content-visibility:auto]",
    image: "object-cover",
  },
  variants: {
    of: { page: { root: "@2xl:grid-cols-3" }, editor: { root: "@2xl:grid-cols-4" } },
  },
});

export function PictureGrid({ pictures }: { pictures: ReadonlyArray<Omit<ViewedPicture, "label">> }) {
  const [start, setStart] = useState(0);
  const [isOpen, setOpen] = useState(false);
  const slots = tiles({ of: "page" });
  const named = pictures.map((picture, index) => ({ ...picture, label: COPY.shared.viewer.alt(index + 1, pictures.length) }));
  return (
    <BlockBox>
      <div className={slots.root()}>
        {named.map((picture, index) => (
          <AriaButton
            key={picture.id}
            data-kit-focus="ring"
            onPress={() => {
              setStart(index);
              setOpen(true);
            }}
            className={slots.tile({ class: "group/toggle" })}>
            <Image
              src={pictureAddress(picture.id, { preview: true })}
              alt={picture.label}
              fill
              sizes="16rem"
              className={slots.image()}
            />
            <span className={`absolute inset-0 ${hoverLook({ host: "toggle" })}`} />
          </AriaButton>
        ))}
      </div>
      <PictureViewer
        pictures={named}
        start={start}
        open={{ isOpen, onOpenChange: setOpen }}
      />
    </BlockBox>
  );
}

/**
 * A match's pictures in its editor's section, each act running at once and open beside an unsaved draft, since none
 * raises the match's version.
 */
export function PictureEditor({
  pictures,
  remove,
  upload,
  carry,
  children,
}: {
  /** The pictures' ids. */
  pictures: readonly string[];
  remove: (id: string) => Promise<ActionAnswer<unknown>>;
  /** Sent one file at a time, a refusal ending the run with what went before it kept. */
  upload: PictureAct;
  carry: Carried;
  /** What stands between the pictures and the upload. */
  children?: ReactNode;
}) {
  const [asked, setAsked] = useState("");
  const [isAsking, setAsking] = useState(false);
  const [refusal, setRefusal] = useState<ActionAnswer | null>(null);
  const slots = tiles({ of: "editor" });
  const router = useRouter();
  const send = answering(
    async (file: File): Promise<ActionAnswer> => {
      const shrunk = await shrinkPicture(file).catch(() => null);
      if (shrunk === null) return { ok: false, reason: COPY.shared.unreadablePicture };
      return upload(pictureForm(carry, shrunk.jpeg));
    },
    () => router.refresh(),
  );
  const sendEach = async (files: readonly File[]) => {
    setRefusal(null);
    for (const [index, file] of files.entries()) {
      const answer = await send(file);
      if (!answer.ok) {
        setRefusal(answer);
        return;
      }
      if (index === files.length - 1) toastAnswer(answer, COPY.shared.toast.done.upload);
    }
  };
  return (
    <>
      {pictures.length === 0 ? (
        <EmptyState
          kind="none"
          plural={COPY.shared.photos}
        />
      ) : (
        <BlockBox>
          <div className={slots.root()}>
            {pictures.map((id, index) => (
              <div
                key={id}
                className={slots.tile()}>
                <Image
                  src={pictureAddress(id, { preview: true })}
                  alt={COPY.shared.viewer.alt(index + 1, pictures.length)}
                  fill
                  sizes="12rem"
                  className={slots.image()}
                />
                <span className="absolute end-1.5 top-1.5 flex rounded-lg bg-bg-overlay">
                  <Button
                    icon="close"
                    label={COPY.shared.withObject(COPY.shared.photo, "remove")}
                    onPress={() => {
                      setAsked(id);
                      setAsking(true);
                    }}
                  />
                </span>
              </div>
            ))}
          </div>
        </BlockBox>
      )}
      {children}
      <FormFooter
        place="section"
        status={statusOf(refusal, false, false)}>
        <PictureFileButton
          label={COPY.shared.withObject(COPY.shared.photos, "upload")}
          several
          onPick={sendEach}
        />
      </FormFooter>
      <ConfirmDialog
        question={{ verb: "remove", subject: COPY.shared.photo, tone: "danger" }}
        open={{ isOpen: isAsking, onOpenChange: setAsking }}
        onConfirm={() => remove(asked)}
      />
    </>
  );
}

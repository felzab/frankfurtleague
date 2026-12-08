"use client";

import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";

import { Button as AriaButton } from "react-aria-components/Button";

import { COPY } from "@/core/copy/shared";

import { BlockBox } from "./BlockBox";
import { Button } from "./Button";
import { Chip } from "./Chip";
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
import { answering } from "./useFormAction";

import type { ActionAnswer } from "@/core/action";
import type { ReactNode } from "react";
import type { Carried, PictureAct } from "./PictureBox";
import type { ViewedPicture } from "./PictureViewer";

const tiles = tv({
  slots: {
    root: "grid grid-cols-2 gap-2",
    tile: "relative block aspect-4/3 w-full overflow-hidden rounded-lg border border-border bg-bg-card",
    image: "object-cover",
  },
  variants: {
    of: { page: { root: "@2xl:grid-cols-3" }, editor: { root: "@2xl:grid-cols-4" } },
    dimmed: { true: { image: "opacity-40" } },
  },
});

/** A match's pictures on its page, in the order given, a tile opening the viewer at its picture. */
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
 * A match's pictures in its editor's section, hidden ones included, each act running at once and open beside an unsaved
 * draft, since none raises the match's version.
 */
export function PictureEditor({
  pictures,
  remove,
  upload,
  carry = {},
  children,
}: {
  pictures: ReadonlyArray<{ id: string; hidden: boolean }>;
  remove: (id: string) => Promise<ActionAnswer<unknown>>;
  /** Sent one file at a time, a refusal ending the run with what went before it kept. */
  upload: PictureAct;
  carry?: Carried;
  /** What stands between the pictures and the upload. */
  children?: ReactNode;
}) {
  const [asked, setAsked] = useState("");
  const [isAsking, setAsking] = useState(false);
  const router = useRouter();
  const send = answering(async (file: File) => upload(pictureForm(carry, (await shrinkPicture(file)).jpeg)), router.refresh);
  const sendEach = async (files: readonly File[]) => {
    for (const [index, file] of files.entries()) {
      const answer = await send(file);
      if (!answer.ok || index === files.length - 1) {
        toastAnswer(answer, COPY.shared.toast.done.upload);
        return;
      }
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
          <div className={tiles({ of: "editor" }).root()}>
            {pictures.map(({ id, hidden }, index) => {
              const slots = tiles({ dimmed: hidden });
              return (
                <div
                  key={id}
                  className={slots.tile()}>
                  <Image
                    src={pictureAddress(id, { view: "admin", preview: true })}
                    alt={COPY.shared.viewer.alt(index + 1, pictures.length)}
                    fill
                    sizes="12rem"
                    className={slots.image()}
                  />
                  {hidden && (
                    <span className="absolute start-1.5 bottom-1.5 flex">
                      <Chip
                        tone="warn"
                        label={COPY.shared.state.hidden}
                      />
                    </span>
                  )}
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
              );
            })}
          </div>
        </BlockBox>
      )}
      {children}
      <FormFooter
        place="section"
        status={null}>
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

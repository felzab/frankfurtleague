"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

import { textOf } from "@/core/copy";

import { cardSurface } from "./cardStyles";
import { Select } from "./Select";
import { useNavigate, usePendingQuery } from "./WholePage";

import type { Copy, Words } from "@/core/copy";
import type { Option } from "./OptionList";

/** The cases one mail is sent in, the chosen one kept in the address under `name`. */
type MailCases = { name: string; label: Copy; options: readonly Option[]; value: string };

function CaseSelect({ name, label, options, value }: MailCases) {
  const navigate = useNavigate();
  const pathname = usePathname();
  const pending = usePendingQuery();
  return (
    <Select
      label={label}
      options={options}
      value={pending?.get(name) ?? value}
      onChange={(id) =>
        id !== null && navigate(`${pathname}?${new URLSearchParams({ [name]: id }).toString()}`, { replace: true, scroll: false })
      }
    />
  );
}

/** About a short mail's height, held until the browser has measured the mail, so the box grows little on arrival. */
const UNMEASURED_PX = 640;

/**
 * A mail's own document in a frame as tall as the mail, no script in it running and, `inert`, no link in it opening:
 * the page's policy would refuse the linked page and leave a browser error in the mail's place.
 */
function MailFrame({ title, html }: { title: Words; html: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(UNMEASURED_PX);

  useEffect(() => {
    const element = frame.current;
    if (element === null) return;
    const observer = new ResizeObserver(([entry]) => entry !== undefined && setHeight(Math.ceil(entry.contentRect.height)));
    const watch = () => {
      const mail = element.contentDocument;
      // Before the mail's document stands, the frame holds an empty one, or one whose body is still to come.
      if (mail?.URL !== "about:srcdoc" || mail.readyState === "loading") return;
      observer.disconnect();
      observer.observe(mail.body);
    };
    // The server's markup may have loaded the mail before this ran; each later case is a load of its own.
    watch();
    element.addEventListener("load", watch);
    return () => {
      element.removeEventListener("load", watch);
      observer.disconnect();
    };
  }, []);

  return (
    <div className={cardSurface({ class: "overflow-hidden" })}>
      <iframe
        ref={frame}
        title={textOf(title)}
        sandbox="allow-same-origin"
        inert
        srcDoc={html}
        className="block w-full"
        style={{ height }}
      />
    </div>
  );
}

/** A mail as its recipient gets it, under the choice of its case where it is sent in more than one. */
export function MailPreview({ title, html, cases }: { title: Words; html: string; cases?: MailCases }) {
  return (
    <>
      {cases !== undefined && <CaseSelect {...cases} />}
      <MailFrame
        title={title}
        html={html}
      />
    </>
  );
}

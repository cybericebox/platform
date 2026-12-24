"use client";

import { useT } from "@/i18n/useT"
import {useEffect, type FormEvent, type ReactNode} from "react";
import {toast} from "react-hot-toast";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {Upload, X} from "lucide-react";
import {useFileDragOverlay} from "./useFileDragOverlay";
import "../eventModal.css";
import "./invites.css";

// The DS modal (.ib-modal) on Radix: raised fill, hairline, header with the
// close button, body, and actions without a divider. With onSubmit the body
// and the actions form one <form>. With fileDrop, a file dragged anywhere over
// the dialog shows a drop overlay and a drop hands the files to onDrop.
export function ManageDialog({open, onOpenChange, title, description, footer, children, onSubmit, size = "sm", fileDrop}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    description?: ReactNode;
    footer: ReactNode;
    children: ReactNode;
    onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
    size?: "sm" | "md";
    fileDrop?: {label: string; onDrop: (files: File[]) => void; disabled?: boolean};
}) {
    const t = useT()
    const drag = useFileDragOverlay(files => fileDrop?.onDrop(files), !!fileDrop && !fileDrop.disabled);
    // A toast of the step before would sit over the title and the close button of a tall dialog on a phone.
    useEffect(() => { if (open) toast.dismiss?.(); }, [open]);
    const body = <><div className="ib-modal__body">{children}</div><footer className="ib-modal__foot">{footer}</footer></>;
    return <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
        <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="ib-modal-backdrop event-modal-backdrop">
                <DialogPrimitive.Content data-event-modal="" className={`ib-modal event-modal${size === "sm" ? " ib-modal--sm" : ""}${drag.active ? " is-file-over" : ""}`} {...(description ? {} : {"aria-describedby": undefined})} {...drag.handlers}
                    onEscapeKeyDown={event => {if (drag.active) {event.preventDefault(); drag.hide();}}}>
                    <header className="ib-modal__head">
                        <div><DialogPrimitive.Title className="ib-modal__title">{title}</DialogPrimitive.Title>{description ? <DialogPrimitive.Description className="ib-modal__desc">{description}</DialogPrimitive.Description> : null}</div>
                        <DialogPrimitive.Close className="ib-icon-btn ib-icon-btn--sm ib-modal__close" aria-label={t("common.close")}><X size={16} /></DialogPrimitive.Close>
                    </header>
                    {onSubmit ? <form className="event-modal__form" onSubmit={onSubmit} noValidate>{body}</form> : body}
                    {drag.active && fileDrop && <div className="event-modal__drop" aria-hidden="true"><Upload size={24} /><span>{fileDrop.label}</span></div>}
                </DialogPrimitive.Content>
            </DialogPrimitive.Overlay>
        </DialogPrimitive.Portal>
    </DialogPrimitive.Root>;
}

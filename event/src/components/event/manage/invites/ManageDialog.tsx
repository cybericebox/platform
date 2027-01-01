"use client";

import {escapeIsOwned} from "@ui/controls/own-escape";
import { useT } from "@/i18n/useT"
import {useEffect, useState, type FormEvent, type ReactNode} from "react";
import {openerOf} from "@ui/controls/opener";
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
export function ManageDialog({open, onOpenChange, title, subject, description, footer, children, onSubmit, size = "sm", fileDrop}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    /** The name of what the dialog is about: its own line, so the question in the title stays short. */
    subject?: ReactNode;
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
    // Radix hands the focus to its own trigger, and these dialogs have none. Who opened it is read while rendering: a
    // field with autoFocus takes the focus before any effect.
    const [opener, setOpener] = useState(() => ({open, control: open ? openerOf() : null}));
    if (opener.open !== open) setOpener({open, control: open ? openerOf() : opener.control});
    const handBack = (event: Event) => {
        if (!opener.control?.isConnected) return;
        event.preventDefault();
        opener.control.focus();
    };
    const body = <><div className="ib-modal__body">{subject ? <p className="event-modal__subject">{subject}</p> : null}{children}</div><footer className="ib-modal__foot">{footer}</footer></>;
    return <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
        <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="ib-modal-backdrop event-modal-backdrop">
                <DialogPrimitive.Content data-event-modal="" className={`ib-modal event-modal${size === "sm" ? " ib-modal--sm" : ""}${drag.active ? " is-file-over" : ""}`} {...(description ? {} : {"aria-describedby": undefined})} {...drag.handlers} onCloseAutoFocus={handBack}
                    onEscapeKeyDown={event => {if (drag.active) {event.preventDefault(); drag.hide();} else if (escapeIsOwned(event)) event.preventDefault();}}>
                    <header className="ib-modal__head">
                        <div><DialogPrimitive.Title className="ib-modal__title">{title}</DialogPrimitive.Title>{description ? <DialogPrimitive.Description className="ib-modal__desc">{description}</DialogPrimitive.Description> : null}</div>
                        <DialogPrimitive.Close className="ib-icon-btn ib-icon-btn--sm ib-modal__close" aria-label={t("common.close")}><X size={16} /></DialogPrimitive.Close>
                    </header>
                    {onSubmit ? <form method="post" className="event-modal__form" onSubmit={onSubmit} noValidate>{body}</form> : body}
                    {drag.active && fileDrop && <div className="event-modal__drop" aria-hidden="true"><Upload size={24} /><span>{fileDrop.label}</span></div>}
                </DialogPrimitive.Content>
            </DialogPrimitive.Overlay>
        </DialogPrimitive.Portal>
    </DialogPrimitive.Root>;
}

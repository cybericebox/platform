"use client";

import { useT } from "@/i18n/useT"
import {useNativeDialogLayer} from "@/components/ui/useNativeDialogLayer";
import {openerOf} from "@ui/controls/opener";
import {useId, useRef, type ReactNode, useLayoutEffect} from "react";
import {X} from "lucide-react";

// ds-v2 modal (components/modal) on a native <dialog>: it lands in the top
// layer, so it stacks correctly over the challenge window. Esc and a click on
// the backdrop close it; focus returns to the opener.
export function DialogModal({open, onClose, title, description, size = "sm", footer, headerActions, closable = true, children}: {
    open: boolean;
    onClose: () => void;
    title: string;
    description?: ReactNode;
    size?: "sm" | "md" | "lg";
    footer?: ReactNode;
    headerActions?: ReactNode;
    // false: no close button, and Esc and a click outside do not close it (a window that must be answered).
    closable?: boolean;
    children: ReactNode;
}) {
    const t = useT()
    const ref = useRef<HTMLDialogElement>(null);
    const titleID = useId();
    const opener = useRef<Element | null>(null);
    // A layout effect: the content is in the DOM only in an open dialog, never a moment before it.
    useLayoutEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        if (open && !dialog.open) {
            opener.current = openerOf();
            dialog.showModal();
        } else if (!open && dialog.open) {
            dialog.close();
        }
    }, [open]);
    const releaseDialogLayer = useNativeDialogLayer(ref, open);
    // Most callers drop the whole component on close, so the dialog never gets to close itself: the focus goes back here.
    useLayoutEffect(() => {
        const dialog = ref.current;
        return () => queueMicrotask(() => {
            const back = opener.current;
            if (dialog && !dialog.isConnected && back instanceof HTMLElement && back.isConnected && document.activeElement === document.body) back.focus();
        });
    }, []);
    return <dialog ref={ref} className={`ib-modal event-dialog${size === "sm" ? " ib-modal--sm" : size === "lg" ? " event-dialog--lg" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleID}
        onClose={event => { if (event.target !== ref.current) return; releaseDialogLayer(); onClose(); if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus(); }}
        onCancel={event => { if (event.target !== ref.current) return; event.preventDefault(); if (closable) onClose(); }}
        onClick={event => {
            if (event.target !== ref.current || !closable) return;
            const box = ref.current.getBoundingClientRect();
            if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose();
        }}>
        {open && <>
            <header className="ib-modal__head">
                <div><h2 className="ib-modal__title" id={titleID}>{title}</h2>{description && <p className="ib-modal__desc">{description}</p>}</div>
                <div className="event-dialog__actions">{headerActions}{closable && <button className="ib-icon-btn ib-icon-btn--sm ib-modal__close" type="button" aria-label={t("common.close")} onClick={onClose}><X aria-hidden="true" /></button>}</div>
            </header>
            <div className="ib-modal__body">{children}</div>
            {footer && <footer className="ib-modal__foot">{footer}</footer>}
        </>}
    </dialog>;
}

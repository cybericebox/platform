"use client";

import { useT } from "@host/i18n/useT"
import {useNativeDialogLayer} from "./use-native-dialog-layer";
import {openerOf} from "../controls/opener";
import {useEffect, useId, useLayoutEffect, useRef, type ReactNode} from "react";
import {EventButton} from "@host/components/ui/event-button";
import "./confirm-dialog.css";

// What a nested layer that is open above the dialog looks like (Radix lists, menus, popovers).
const NESTED_LAYER = "[data-radix-popper-content-wrapper],[role=listbox],[role=menu]";

// ds-v2 confirm dialog (components/confirm-dialog): a question as the title,
// one or two lines about the consequence, an optional emphasized object name,
// “Cancel” + the action. tone="danger" makes the action the solid danger
// button. Focus starts on “Cancel”; Esc and the backdrop cancel unless the
// action is running. Errors stay inside the dialog; the busy action shows the
// event logo, never a spinner.
//
// A native <dialog> in the top layer, so it stacks over DialogModal and over
// Radix dialogs alike. Inside a Radix dialog render it within the dialog's
// content: its Esc is caught first, so the parent stays open.
export function ConfirmDialog({open, onCancel, title, description, subject, confirmLabel, busyLabel, cancelLabel, tone = "default", busy = false, disabled = false, error, onConfirm, children}: {
    open: boolean;
    onCancel: () => void;
    title: string;
    description?: ReactNode;
    subject?: ReactNode;
    confirmLabel: string;
    // The running action in the present tense (“Deleting”), shown in the button while busy.
    busyLabel: string;
    cancelLabel?: string;
    tone?: "default" | "danger";
    busy?: boolean;
    disabled?: boolean;
    error?: ReactNode;
    onConfirm: () => void;
    children?: ReactNode;
}) {
    const t = useT()
    const ref = useRef<HTMLDialogElement>(null);
    const cancelRef = useRef<HTMLButtonElement>(null);
    const opener = useRef<Element | null>(null);
    const titleID = useId();
    const descriptionID = useId();
    const cancel = () => {if (!busy) onCancel();};

    const release = useNativeDialogLayer(ref, open);

    // A layout effect: the content is in the DOM only in an open dialog, never a moment before it.
    useLayoutEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        if (open && !dialog.open) {
            opener.current = openerOf();
            dialog.showModal();
            cancelRef.current?.focus();
        } else if (!open && dialog.open) {
            dialog.close();
            // The page behind is still inert here and would refuse the focus.
            release();
            if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
        }
    }, [open, release]);

    // A caller may remove the dialog instead of closing it: the keyboard still goes back to who opened it.
    useLayoutEffect(() => {
        const dialog = ref.current;
        return () => queueMicrotask(() => {
            if (dialog && !dialog.isConnected && opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
        });
    }, []);

    // Window capture runs before document listeners (Radix closes its dialog
    // on Esc there), so only this dialog reacts. A list, menu or calendar
    // opened from inside the dialog closes first: its Esc is left to it.
    useEffect(() => {
        if (!open) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            if (event.target instanceof Element && event.target.closest(NESTED_LAYER)) return;
            event.preventDefault();
            event.stopPropagation();
            if (!busy) onCancel();
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [open, busy, onCancel]);

    return <dialog ref={ref} className="ib-modal ib-modal--sm event-confirm" role="alertdialog" aria-modal="true"
        aria-labelledby={titleID} aria-describedby={description ? descriptionID : undefined}
        onCancel={event => {if (event.target !== ref.current) return; event.preventDefault(); cancel();}}
        onClick={event => {
            if (event.target !== ref.current) return;
            const box = ref.current.getBoundingClientRect();
            if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) cancel();
        }}>
        {open && <>
            <header className="ib-modal__head"><div>
                <h2 className="ib-modal__title" id={titleID}>{title}</h2>
                {description ? <p className="ib-modal__desc" id={descriptionID}>{description}</p> : null}
            </div></header>
            {(subject || children || error) ? <div className="ib-modal__body">
                {subject ? <p className="event-confirm__subject">{subject}</p> : null}
                {children}
                {error ? <p className="event-confirm__error" role="alert">{error}</p> : null}
            </div> : null}
            <footer className="ib-modal__foot">
                <button ref={cancelRef} className="ib-btn" type="button" disabled={busy} onClick={onCancel}>{cancelLabel ?? t("common.cancel")}</button>
                <EventButton className={`ib-btn ${tone === "danger" ? "ib-btn--danger-solid" : "ib-btn--primary"}`} type="button" busy={busy} busyLabel={busyLabel} disabled={disabled} onClick={onConfirm}>{confirmLabel}</EventButton>
            </footer>
        </>}
    </dialog>;
}

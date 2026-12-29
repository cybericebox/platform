"use client";

import { useT } from "@/i18n/useT"
import {useState, type ReactNode} from "react";
import {History, MoreHorizontal, Pencil, RotateCcw, Send, Trash2, type LucideIcon} from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import type {TemplateMode} from "./notificationModel";

type Item = {key: string; label: string; icon: LucideIcon; onSelect: () => void; danger?: boolean; disabled?: boolean};

// The actions of a template page: `save`, the «⋯» menu and the one primary button. A platform template is only shown;
// “Customize for this event” makes the event copy. A published copy is edited through a draft; “Restore the default”
// deletes the event's versions and goes back to the platform template.
export function TemplateActions({mode, canManage, busy, save, publish, onTest, onVersions, onCustomize, onEdit, onRestore, onReset, onDeleteDraft}: {
    mode: TemplateMode;
    canManage: boolean;
    busy: boolean;
    save?: ReactNode;
    publish?: ReactNode;
    onTest?: () => void;
    onVersions?: () => void;
    onCustomize: () => void;
    onEdit: () => void;
    onRestore: () => void;
    // Resolves to true when done, or to the error text, which stays inside the confirmation.
    onReset: () => Promise<true | string>;
    // Same contract: deletes the open draft, the published version stays.
    onDeleteDraft: () => Promise<true | string>;
}) {
    const t = useT()
    const [confirming, setConfirming] = useState(false);
    const [resetting, setResetting] = useState(false);
    const [error, setError] = useState("");
    const [deleting, setDeleting] = useState(false);
    const [deletingDraft, setDeletingDraft] = useState(false);
    const [draftError, setDraftError] = useState("");

    async function confirm() {
        setResetting(true);
        setError("");
        const done = await onReset();
        setResetting(false);
        if (done === true) setConfirming(false);
        else setError(done);
    }

    async function confirmDeleteDraft() {
        setDeletingDraft(true);
        setDraftError("");
        const done = await onDeleteDraft();
        setDeletingDraft(false);
        if (done === true) setDeleting(false);
        else setDraftError(done);
    }

    const manage = canManage && mode !== "none";
    const items: Item[] = [
        ...(manage && onTest ? [{key: "test", label: t("manage.email.sendTest"), icon: Send, onSelect: onTest, disabled: busy}] : []),
        ...(onVersions ? [{key: "versions", label: t("manage.notifications.versions"), icon: History, onSelect: onVersions}] : []),
        ...(manage && mode === "edit" ? [{key: "delete", label: t("manage.notifications.deleteDraft"), icon: Trash2, danger: true, disabled: busy, onSelect: () => {setDraftError(""); setDeleting(true);}}] : []),
        ...(manage && mode !== "platform" ? [{key: "reset", label: t("manage.notifications.restoreDefault"), icon: RotateCcw, danger: true, disabled: busy, onSelect: () => {setError(""); setConfirming(true);}}] : []),
    ];

    return <>
        {save}
        {items.length > 0 && <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger className="ib-icon-btn" type="button" aria-label={t("manage.editor.draft.more")}><MoreHorizontal size={18} aria-hidden="true"/></DropdownMenu.Trigger>
            <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox event-draft-menu" sideOffset={4} align="end" collisionPadding={8}>
                {items.map(item => <DropdownMenu.Item key={item.key} className={`ib-listbox__opt${item.danger ? " event-draft-menu__danger" : ""}`} disabled={item.disabled} onSelect={item.onSelect}><item.icon size={16} aria-hidden="true"/>{item.label}</DropdownMenu.Item>)}
            </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root>}
        {manage && mode === "platform" && <button className="ib-btn ib-btn--primary" type="button" disabled={busy} onClick={onCustomize}>{t("manage.notifications.customize")}</button>}
        {manage && mode === "view" && <button className="ib-btn ib-btn--primary" type="button" disabled={busy} onClick={onEdit}><Pencil size={15}/> {t("manage.notifications.edit")}</button>}
        {manage && mode === "previous" && <button className="ib-btn ib-btn--primary" type="button" disabled={busy} onClick={onRestore}>{t("manage.notifications.restoreAsDraft")}</button>}
        {manage && publish}
        <ConfirmDialog open={confirming} onCancel={() => setConfirming(false)} tone="danger" busy={resetting} busyLabel={t("common.busy.resetting")} error={error || undefined}
            title={t("manage.notifications.resetTemplateTitle")} description={t("manage.notifications.resetTemplateBody")}
            confirmLabel={t("manage.notifications.restoreDefault")} onConfirm={() => void confirm()} />
        <ConfirmDialog open={deleting} onCancel={() => setDeleting(false)} tone="danger" busy={deletingDraft} busyLabel={t("common.busy.deleting")} error={draftError || undefined}
            title={t("manage.notifications.deleteDraftTitle")} description={t("manage.notifications.deleteDraftBody")}
            confirmLabel={t("manage.notifications.deleteDraftConfirm")} onConfirm={() => void confirmDeleteDraft()} />
    </>;
}

"use client";

import {toast} from "react-hot-toast";
import {useId, useState} from "react";
import {createLiveScreen, deleteLiveScreen, duplicateLiveScreen, renameLiveScreen, type LiveScreenSummary} from "@/api/manageLive";
import {DialogModal} from "@/components/event/DialogModal";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EventButton} from "@/components/ui/EventButton";
import {failureText} from "@/components/ui/toastApiError";
import {useT} from "@/i18n/useT";
import {t} from "@/i18n/t";

export const liveScreenNameMax = 40;

// A screen a page shows is not deleted: the server names the page(s) in the public context of its refusal.
const screenInUseCode = 1165;
function screenInUse(failure: unknown): string | null {
    const {code, context} = failure as {code?: unknown; context?: Record<string, unknown>};
    return typeof code === "number" && code % 10_000 === screenInUseCode && typeof context?.page === "string" ? t("manage.live.screens.inUse", {page: context.page}) : null;
}

type Busy = "create" | "duplicate" | "rename" | "delete" | null;

// Create, rename, duplicate and delete of a screen, with their dialogs: one behaviour for the list and the editor.
export function useLiveScreenActions({eventID, screens, onChanged}: {
    eventID: string; screens: LiveScreenSummary[];
    // The list changed; `select` is the screen to open next (a new or the remaining one).
    onChanged: (select?: string) => void;
}) {
    const t = useT()
    const [busy, setBusy] = useState<Busy>(null);
    const [renaming, setRenaming] = useState<{id: string; name: string} | null>(null);
    // A new screen asked with a name (the list); the editor creates one at once.
    const [naming, setNaming] = useState<string | null>(null);
    const [deleting, setDeleting] = useState<LiveScreenSummary | null>(null);
    const [error, setError] = useState("");
    const nameID = useId();
    const name = renaming?.name ?? naming ?? "";
    const nameError = (renaming !== null || naming !== null) && !name.trim() ? t("manage.live.screens.nameMissing") : null;

    async function run(kind: NonNullable<Busy>, action: () => Promise<string | undefined>, done?: () => void) {
        setBusy(kind); setError("");
        try {
            const select = await action();
            done?.();
            onChanged(select);
        } catch (failure) {setError(screenInUse(failure) ?? failureText(failure, t("manage.live.screens.error")));}
        finally {setBusy(null);}
    }
    const close = () => {setRenaming(null); setNaming(null);};
    const submit = () => {
        if (nameError) return;
        if (renaming) void run("rename", async () => {await renameLiveScreen(eventID, renaming.id, renaming.name.trim()); return undefined;}, close);
        else void run("create", async () => (await createLiveScreen(eventID, {Name: name.trim()})).ID, close);
    };

    const dialogs = <>
        <DialogModal open={renaming !== null || naming !== null} onClose={close} size="sm" title={t(renaming ? "manage.live.screens.renameTitle" : "manage.live.screens.create")}
            footer={<>
                <button className="ib-btn" type="button" onClick={close}>{t("common.cancel")}</button>
                <EventButton className="ib-btn ib-btn--primary" busy={busy === "rename" || busy === "create"} busyLabel={t(renaming ? "manage.live.screens.renaming" : "manage.live.screens.creating")} disabled={!!nameError}
                    onClick={submit}>{t(renaming ? "manage.live.screens.renameSave" : "manage.live.screens.createSave")}</EventButton>
            </>}>
            <div className="event-live-field">
                <label className="event-live-field__label" htmlFor={nameID}>{t("manage.live.screens.name")}</label>
                <input id={nameID} className="event-manage-input" value={name} maxLength={liveScreenNameMax} autoFocus
                    aria-invalid={!!nameError || undefined} aria-describedby={nameError ? `${nameID}-error` : undefined}
                    onChange={change => {if (renaming) setRenaming({...renaming, name: change.target.value}); else setNaming(change.target.value);}} />
                {nameError && <small id={`${nameID}-error`} className="event-manage-validation" role="alert">{nameError}</small>}
                {error && <small className="event-manage-validation" role="alert">{error}</small>}
            </div>
        </DialogModal>
        <ConfirmDialog open={deleting !== null} onCancel={() => setDeleting(null)} tone="danger" title={t("manage.live.screens.deleteTitle")} subject={deleting?.Name}
            description={t("manage.live.screens.deleteBody")} confirmLabel={t("manage.live.screens.deleteConfirm")} busyLabel={t("common.busy.removing")} busy={busy === "delete"} error={deleting ? error : undefined}
            onConfirm={() => {
                const gone = deleting;
                if (gone) void run("delete", async () => {
                    await deleteLiveScreen(eventID, gone.ID);
                    toast.success(t("manage.live.screens.deleted"));
                    return screens.find(screen => screen.ID !== gone.ID)?.ID;
                }, () => setDeleting(null));
            }} />
    </>;

    return {
        busy, dialogs,
        // A failure with no dialog open to say it in.
        error: deleting || renaming || naming !== null ? "" : error,
        create: () => void run("create", async () => (await createLiveScreen(eventID)).ID),
        createNamed: () => {setError(""); setNaming(t("manage.live.screens.newName", {number: screens.length + 1}));},
        duplicate: (screen: LiveScreenSummary) => void run("duplicate", async () => (await duplicateLiveScreen(eventID, screen.ID)).ID),
        rename: (screen: LiveScreenSummary) => {setError(""); setRenaming({id: screen.ID, name: screen.Name});},
        remove: (screen: LiveScreenSummary) => {setError(""); setDeleting(screen);},
    };
}

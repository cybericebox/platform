"use client";

import type {AutosaveStatus} from "@ui/page/useDraftAutosave";
import { useT } from "@/i18n/useT"
import {useState, type ReactNode} from "react";
import {ArrowUpRight, MoreHorizontal, RotateCcw, Send, Trash2} from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {t} from "@/i18n/t";
import {EventButton} from "@/components/ui/EventButton";

export type DraftState = {
    // Local edits not yet saved as a draft.
    dirty: boolean;
    // A saved draft differs from the published version.
    hasDraft: boolean;
    // The page has been published at least once (the landing always is).
    published: boolean;
};

export function draftStateLabel({dirty, hasDraft, published}: DraftState): {title: string; detail: string} {
    if (dirty) return {title: t("manage.editor.draft.dirtyTitle"), detail: t("manage.editor.draft.dirtyDetail")};
    if (!published) return {title: t("manage.editor.draft.unpublishedTitle"), detail: t("manage.editor.draft.unpublishedDetail")};
    if (hasDraft) return {title: t("manage.editor.draft.draftTitle"), detail: t("manage.editor.draft.draftDetail")};
    return {title: t("manage.editor.draft.publishedTitle"), detail: t("manage.editor.draft.publishedDetail")};
}

// What a phone's foot bar has no room for: the state, the way to the page on the site and its removal.
/** The state in words: of a draft that saves itself first how the saving goes, then where the page stands. */
function stateWords(state: DraftState, autosave: AutosaveStatus | undefined, t: (key: string) => string): string {
    if (autosave === "saving") return t("common.busy.saving");
    if (autosave === "error") return t("ui.autosave.error");
    if (autosave === "stopped") return t("ui.autosave.stopped");
    if (autosave === "invalid") return t("ui.autosave.invalid");
    if (autosave === "saved" && state.hasDraft) return t("ui.autosave.saved");
    return draftStateLabel(autosave ? {...state, dirty: false} : state).title;
}

export function PhoneDraftState({state, autosave, openHref, onDelete, children}: {state: DraftState; autosave?: AutosaveStatus; openHref?: string; onDelete?: () => void; children?: ReactNode}) {
    const t = useT()
    return <div className="event-page-phone-state">
        {children}
        <span className="event-page-phone-state__state">{stateWords(state, autosave, t)}</span>
        {openHref && <a className="ib-btn" href={openHref} target="_blank" rel="noreferrer"><ArrowUpRight size={16} aria-hidden="true" /> {t("manage.content.landing.openOnSite")}</a>}
        {onDelete && <button className="ib-btn event-draft-menu__danger" type="button" onClick={onDelete}><Trash2 size={16} aria-hidden="true" /> {t("manage.content.page.delete")}</button>}
    </div>;
}

/**
 * The draft actions of a page, for its page line: the state, the actions that have something to act on, the link to
 * the page on the site and “Publish”; removing a whole page waits in “⋯”. “Save” stores a draft that is never public; “Publish” saves pending
 * edits first and then publishes. “Discard changes” drops the stored draft and
 * returns to the published version; the dialog stays open until that is done,
 * and a failure shows inside it (onDiscardDraft resolves to the error text).
 */
export function DraftBar({state, autosave, busy, canManage, invalid, onSave, onPublish, onRevertLocal, onDiscardDraft, openHref, onDelete, publishBySwitch = false}: {
    state: DraftState;
    busy: "save" | "publish" | "discard" | null;
    canManage: boolean;
    invalid: boolean;
    // The draft saves itself: the bar says how it goes, and there is no «Save».
    autosave?: AutosaveStatus;
    // «Save» of what is not a draft yet (a new page).
    onSave?: () => void;
    onPublish: () => void;
    onRevertLocal: () => void;
    onDiscardDraft?: () => Promise<string | null>;
    // The published page on the site, and the removal of the whole page; both stand in the menu.
    openHref?: string;
    onDelete?: () => void;
    // The page is off the site and a switch beside the bar puts it there: no second “Publish”.
    publishBySwitch?: boolean;
}) {
    const t = useT()
    const [confirmDiscard, setConfirmDiscard] = useState(false);
    const [discardError, setDiscardError] = useState("");
    // “Cancel” drops every unsaved edit, so it asks first.
    const [confirmRevert, setConfirmRevert] = useState(false);
    const words = stateWords(state, autosave, t);
    const canPublish = state.dirty || state.hasDraft || !state.published;
    // What saves itself has nothing to give up, unless it cannot be saved.
    const revert = canManage && state.dirty && (!autosave || autosave === "invalid" || autosave === "error" || autosave === "stopped");
    const discard = canManage && !state.dirty && state.hasDraft && state.published && !!onDiscardDraft;
    return <div className="event-draft-bar" role="region" aria-label={t("manage.editor.draft.region")}>
        {(!publishBySwitch || state.dirty) && <span className="event-draft-bar__state" role="status">{words}</span>}
        {revert && <button className="ib-btn" type="button" disabled={!!busy} onClick={() => setConfirmRevert(true)}><RotateCcw size={16} aria-hidden="true" /> {t("common.cancel")}</button>}
        {discard && <button className="ib-btn" type="button" disabled={!!busy} onClick={() => {setDiscardError(""); setConfirmDiscard(true);}}><RotateCcw size={16} aria-hidden="true" /> {t("manage.editor.draft.discard")}</button>}
        {canManage && state.dirty && onSave && <EventButton saveDirty className="ib-btn" type="button" disabled={invalid || !!busy} onClick={() => {if (!invalid && !busy) onSave();}} busy={busy === "save"} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton>}
        {openHref && <EventTooltip content={t("manage.content.landing.openOnSite")}>{id => <a className="ib-icon-btn" href={openHref} target="_blank" rel="noreferrer" aria-label={t("manage.content.landing.openOnSite")} aria-describedby={id}><ArrowUpRight size={18} aria-hidden="true" /></a>}</EventTooltip>}
        {canManage && onDelete && <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger className="ib-icon-btn" type="button" aria-label={t("manage.editor.draft.more")}><MoreHorizontal size={18} aria-hidden="true" /></DropdownMenu.Trigger>
            <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox event-draft-menu" sideOffset={4} align="end" collisionPadding={8}>
                <DropdownMenu.Item className="ib-listbox__opt event-draft-menu__danger" disabled={!!busy} onSelect={onDelete}><Trash2 size={16} aria-hidden="true" />{t("manage.content.page.delete")}</DropdownMenu.Item>
            </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root>}
        {/* Nothing to publish: the state alone says so. */}
        {canManage && !publishBySwitch && (canPublish || busy === "publish") && <EventButton className="ib-btn ib-btn--primary" type="button" disabled={invalid || !!busy} onClick={onPublish} busy={busy === "publish"} busyLabel={t("common.busy.publishing")}><Send size={16} /> {t("manage.editor.draft.publish")}</EventButton>}
        <ConfirmDialog open={confirmDiscard} onCancel={() => {if (!busy) setConfirmDiscard(false);}} tone="danger" busy={busy === "discard"} busyLabel={t("common.busy.discarding")} disabled={!!busy} error={discardError || undefined}
            title={t("manage.editor.draft.discardTitle")} description={t("manage.editor.draft.discardBody")}
            cancelLabel={t("manage.editor.draft.keep")} confirmLabel={t("manage.editor.draft.discard")} onConfirm={async () => {
                setDiscardError("");
                const failed = await onDiscardDraft?.();
                if (failed) setDiscardError(failed); else setConfirmDiscard(false);
            }} />
        <ConfirmDialog open={confirmRevert} onCancel={() => setConfirmRevert(false)} tone="danger"
            title={t("manage.editor.draft.revertTitle")} description={t("manage.editor.draft.revertBody")}
            confirmLabel={t("manage.editor.draft.revertAction")} busyLabel={t("common.busy.discarding")} onConfirm={() => {setConfirmRevert(false); onRevertLocal();}} />
    </div>;
}

"use client";

import { useT } from "@/i18n/useT"
import {useSessionDraftState} from "./manualDraft";
import {useEffect, useRef, useState, type ChangeEvent, type DragEvent} from "react";
import {ImagePlus, Pencil, Trash2} from "lucide-react";
import {uploadManageBrandDraft, type BrandAssetChange} from "@/api/manage";
import {imageUploadMessage} from "@/api/apiErrors";
import {fitImage, fitImageMaxSide} from "@/utils/fitImage";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {ManageFieldLabel} from "./ManageFieldLabel";
import {safeMediaSrc} from "@/utils/safeUrl";
import {EventButton} from "@/components/ui/EventButton";

type Kind = "preview" | "logo" | "favicon";
type Draft = {action: "keep" | "remove" | "replace"; fileID?: string; previewURL?: string; fileName?: string; uploadedAt?: number};

export function useBrandDraft(eventID: string, kind: Kind, currentURL: string, maxBytes: number) {
    const t = useT()
    const [draft, setDraft] = useSessionDraftState<Draft>(`brand-${kind}`, {action: "keep"}, {reconcile: true, serialize: value => ({action: value.action, fileID: value.fileID, fileName: value.fileName, uploadedAt: value.uploadedAt}), dirty: value => value.action === "replace" || value.action === "remove" && !!currentURL});
    const [savedURL, setSavedURL] = useState<{eventID: string; url: string} | null>(null);
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState("");
    useEffect(() => () => { if (draft.previewURL) URL.revokeObjectURL(draft.previewURL); }, [draft.previewURL]);

    async function select(file?: File): Promise<boolean> {
        if (!file || uploading) return false;
        const validType = kind === "favicon" ? file.type === "image/png" : ["image/png", "image/jpeg", "image/webp"].includes(file.type);
        const invalid = () => setError(kind === "favicon" ? t("manage.appearance.brand.faviconInvalid") : t("manage.appearance.brand.imageInvalid", {size: Math.round(maxBytes / (1 << 20))}));
        if (!validType || file.size === 0) {
            invalid();
            return false;
        }
        setUploading(true); setError("");
        try {
            // A favicon is a small fixed-size icon: never rescaled.
            const fitted = kind === "favicon" ? file : await fitImage(file);
            if (fitted.size > maxBytes) {
                invalid();
                return false;
            }
            const fileID = await uploadManageBrandDraft(eventID, kind, fitted);
            setDraft({action: "replace", fileID, fileName: fitted.name, uploadedAt: Date.now(), previewURL: URL.createObjectURL(fitted)});
            return true;
        } catch (error) {
            setError(imageUploadMessage(error, t("manage.appearance.brand.uploadFailed")));
            return false;
        } finally {
            setUploading(false);
        }
    }

    function reset() { setDraft({action: "remove"}); setError(""); }
    function saved(url: string) { setSavedURL({eventID, url}); setDraft(current => current === draft ? {action: "keep"} : current); setError(""); }
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (draft.action !== "replace" || !draft.uploadedAt) return;
        const remaining = draft.uploadedAt + 24 * 60 * 60 * 1000 - 60_000 - Date.now();
        if (remaining <= 0) return;
        const timer = window.setTimeout(() => setNow(Date.now()), remaining);
        return () => window.clearTimeout(timer);
    }, [draft.action, draft.uploadedAt]);
    const expired = draft.action === "replace" && (!draft.uploadedAt || now - draft.uploadedAt >= 24 * 60 * 60 * 1000 - 60_000);
    const source = safeMediaSrc(draft.action === "replace" ? draft.previewURL ?? "" : draft.action === "remove" ? "" : savedURL?.eventID === eventID ? savedURL.url : currentURL);
    const change: BrandAssetChange = {Action: draft.action, ...(draft.action === "replace" ? {FileID: draft.fileID} : {})};
    return {source, change, dirty: draft.action === "replace" || draft.action === "remove" && !!(savedURL?.eventID === eventID ? savedURL.url : currentURL), uploading, expired, fileName: draft.fileName, error: expired ? t("manage.appearance.brand.draftExpired") : error, select, reset, saved};
}

export type BrandDraftControl = ReturnType<typeof useBrandDraft>;

export function BrandDraftField({id, title, help, hint, kind, draft, disabled, onFileSelected}: {
    id: string; title: string; help: string; hint: string; kind: Kind; draft: BrandDraftControl; disabled: boolean; onFileSelected?: (file: File) => void;
}) {
    const t = useT()
    const inputRef = useRef<HTMLInputElement>(null);
    function handleChange(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0];
        if (file) void draft.select(file).then(accepted => {if (accepted) onFileSelected?.(file);});
        event.target.value = "";
    }
    function handleDrop(event: DragEvent<HTMLButtonElement>) {
        event.preventDefault();
        const file = event.dataTransfer.files?.[0];
        if (!disabled && !draft.uploading && file) void draft.select(file).then(accepted => {if (accepted) onFileSelected?.(file);});
    }
    return <div className="event-brand-field" role="group" aria-label={title} aria-invalid={!!draft.error || undefined} aria-describedby={draft.error ? `${id}-error` : undefined}>
        <ManageFieldLabel title={title} help={[help, hint.replace(" · ", "\n"), ...(kind === "favicon" ? [] : [t("manage.images.autoShrink", {side: fitImageMaxSide})])].join("\n\n")} />
        <input ref={inputRef} id={id} type="file" hidden accept={kind === "favicon" ? "image/png" : "image/png,image/jpeg,image/webp"} onChange={handleChange} disabled={disabled || draft.uploading} />
        {draft.source ? <div className={`event-brand-current event-brand-current--${kind}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- Local blob and event media proxy need immediate draft preview. */}
            <img src={draft.source} alt={title} />
            {!disabled && <div className="event-brand-current__actions">
                <EventTooltip content={t("manage.appearance.brand.change", {title: title.toLowerCase()})}>{tooltipID => <button className="ib-btn event-brand-change" type="button" aria-label={t("manage.appearance.brand.change", {title: title.toLowerCase()})} aria-describedby={tooltipID} disabled={draft.uploading} onClick={() => inputRef.current?.click()}><Pencil size={16} /></button>}</EventTooltip>
                <EventTooltip content={t("manage.appearance.brand.removeTip")}>{tooltipID => <button className="ib-btn event-brand-remove" type="button" aria-label={t("manage.appearance.brand.remove", {title: title.toLowerCase()})} aria-describedby={tooltipID} disabled={draft.uploading} onClick={draft.reset}><Trash2 size={16} /></button>}</EventTooltip>
            </div>}
        </div> : <EventButton className={`event-brand-drop event-brand-drop--${kind}`} type="button" onClick={() => inputRef.current?.click()} onDragOver={event => event.preventDefault()} onDrop={handleDrop} disabled={disabled || draft.uploading} busy={draft.uploading} busyLabel={t("common.busy.uploading")}>
            <ImagePlus size={22} aria-hidden="true" />
            <span className="event-brand-drop__action"><strong>{t("manage.appearance.brand.attach")}</strong><small>{t("manage.appearance.brand.drop")}</small></span>
        </EventButton>}
        {draft.fileName && !draft.source && !draft.expired && <small>{t("manage.appearance.brand.pending", {name: draft.fileName})}</small>}
        {draft.error && <small id={`${id}-error`} className="event-brand-field__error" role="alert">{draft.error}</small>}
    </div>;
}

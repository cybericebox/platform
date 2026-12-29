"use client";

import { useT } from "@/i18n/useT"
import {useSessionDraftState} from "./manualDraft";
import {useEffect, useState} from "react";
import {UploadField} from "@ui/controls/upload-field";
import {EventBrandLogo} from "@/components/event/EventBrandLogo";
import {useManager} from "./ManagerShell";
import {ManageFieldHelp} from "./ManageFieldLabel";
import {ManageApiError, uploadManageBrandDraft, type BrandAssetChange} from "@/api/manage";
import {imageUploadMessage} from "@/api/apiErrors";
import {fitImage} from "@/utils/fitImage";
import {safeMediaSrc} from "@/utils/safeUrl";

type Kind = "preview" | "logo" | "favicon";
type Draft = {action: "keep" | "remove" | "replace"; fileID?: string; previewURL?: string; fileName?: string; uploadedAt?: number};

export function useBrandDraft(eventID: string, kind: Kind, currentURL: string, maxBytes: number) {
    const t = useT()
    const [draft, setDraft] = useSessionDraftState<Draft>(`brand-${kind}`, {action: "keep"}, {reconcile: true, serialize: value => ({action: value.action, fileID: value.fileID, fileName: value.fileName, uploadedAt: value.uploadedAt}), dirty: value => value.action === "replace" || value.action === "remove" && !!currentURL});
    const [savedURL, setSavedURL] = useState<{eventID: string; url: string} | null>(null);
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState("");
    const [progress, setProgress] = useState<number | null>(null);    useEffect(() => () => { if (draft.previewURL) URL.revokeObjectURL(draft.previewURL); }, [draft.previewURL]);

    async function select(file?: File): Promise<boolean> {
        if (!file || uploading) return false;
        const validType = kind === "favicon" ? file.type === "image/png" : ["image/png", "image/jpeg", "image/webp"].includes(file.type);
        const tooBig = () => setError(t("manage.appearance.brand.tooBig", {size: maxBytes >= 1 << 20 ? t("manage.appearance.brand.mb", {n: Math.round(maxBytes / (1 << 20))}) : t("manage.appearance.brand.kb", {n: Math.round(maxBytes / 1024)})}));
        if (!validType || file.size === 0) {
            setError(t(kind === "favicon" ? "manage.appearance.brand.onlyPng" : "manage.appearance.brand.onlyImage"));
            return false;
        }
        setUploading(true); setError(""); setProgress(null);        try {
            // A favicon is a small fixed-size icon: never rescaled.
            const fitted = kind === "favicon" ? file : await fitImage(file);
            if (fitted.size > maxBytes) {
                tooBig();
                return false;
            }
            const fileID = await uploadManageBrandDraft(eventID, kind, fitted, setProgress);
            setDraft({action: "replace", fileID, fileName: fitted.name, uploadedAt: Date.now(), previewURL: URL.createObjectURL(fitted)});
            return true;
        } catch (error) {
            // A refused file says why at the field; only a failed network or server gets the general line.
            const status = error instanceof ManageApiError ? error.status : 0;
            if (status === 413) tooBig();
            else setError(imageUploadMessage(error, t(status === 400 ? (kind === "favicon" ? "manage.appearance.brand.onlyPng" : "manage.appearance.brand.onlyImage") : "manage.appearance.brand.uploadFailed")));
            return false;
        } finally {
            setUploading(false);
        }
    }

    function reset() { setDraft({action: "remove"}); setError(""); }
    function discard() { setDraft({action: "keep"}); setError(""); }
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
    return {source, change, dirty: draft.action === "replace" || draft.action === "remove" && !!(savedURL?.eventID === eventID ? savedURL.url : currentURL), uploading, progress, expired, fileName: draft.fileName, error: expired ? t("manage.appearance.brand.draftExpired") : error, select, reset, discard, saved};
}

export type BrandDraftControl = ReturnType<typeof useBrandDraft>;

export function BrandDraftField({id, title, where, format, kind, draft, disabled, onFileSelected}: {
    id: string; title: string; where: string; format: string; kind: Kind; draft: BrandDraftControl; disabled: boolean; onFileSelected?: (file: File) => void;
}) {
    const {event} = useManager();
    return <UploadField id={id} title={title} help={<ManageFieldHelp title={title} help={where} />} format={format} shape={kind === "favicon" ? "icon" : kind === "logo" ? "logo" : "wide"}
        src={draft.source || undefined} accept={kind === "favicon" ? "image/png" : "image/png,image/jpeg,image/webp"}
        disabled={disabled} busy={draft.uploading} progress={draft.progress} busyMark={<EventBrandLogo event={event} className="event-loading-logo" size={16} />}
        error={draft.error || undefined} onRemove={disabled ? undefined : draft.reset}
        onSelect={file => {void draft.select(file).then(accepted => {if (accepted) onFileSelected?.(file);});}} />;
}

"use client";

import {downloadedToast} from "@/components/ui/feedback";
import { useT } from "@/i18n/useT"
import {useId, useState} from "react";
import {Download} from "lucide-react";
import {BusyMark} from "@/components/ui/EventButton";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {formatFileSize} from "./challengeBoardModel";

// A real attachment download: cookies accompany cross-origin API requests and only
// a temporary blob URL reaches the browser download target.
export async function downloadAttachment(url: string, filename: string): Promise<void> {
    const response = await fetch(url, {credentials: "include", cache: "no-store"});
    if (!response.ok) throw new Error(String(response.status));
    const href = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = href; link.download = filename;
    document.body.append(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export function AttachmentDownload({url, name, size}: {url: string; name: string; size?: number}) {
    const t = useT()
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const errorID = useId();
    const sizeID = useId();
    const action = t("challenges.file.download");
    return <>
        <EventTooltip content={action} silent>{() => <button type="button" className={`ib-cmodal__file${busy ? " is-busy" : ""}`} disabled={busy} aria-busy={busy || undefined} aria-label={busy ? undefined : t("challenges.file.downloadNamed", {name})} aria-describedby={failed ? errorID : size === undefined ? undefined : sizeID} onClick={() => {
            if (busy) return;
            setBusy(true); setFailed(false);
            void downloadAttachment(url, name).then(() => downloadedToast(t)).catch(() => setFailed(true)).finally(() => setBusy(false));
        }}><span className="ib-cmodal__file-icon" aria-hidden="true">{busy ? <BusyMark /> : <Download />}</span><span className="ib-cmodal__file-text"><span>{name}</span><span className="ib-cmodal__size"><span id={sizeID} aria-hidden={busy || undefined}>{size === undefined ? "" : formatFileSize(size)}</span><span className="ib-cmodal__download-status" aria-hidden={!busy || undefined} role={busy ? "status" : undefined}>{t("common.busy.downloading")}</span></span></span></button>}</EventTooltip>
        {failed && <p id={errorID} role="alert" className="ib-cmodal__msg is-error">{t("challenges.file.failed")}</p>}
    </>;
}

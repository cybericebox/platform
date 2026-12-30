"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import {BANNER_TEXT_MAX, createManageBanner} from "@/api/manageBanners";
import {DialogModal} from "@/components/event/DialogModal";
import {EventButton} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";

// «Оголосити»: a banner for the participants of the event (the existing announcements), from the running event.
export function AnnounceDialog({eventID, initialText, onClose, onDone}: {eventID: string; initialText: string; onClose: () => void; onDone: () => void}) {
    const t = useT()
    const [text, setText] = useState(initialText);
    const [busy, setBusy] = useState(false);
    const empty = !text.trim();
    async function submit(event: React.FormEvent) {
        event.preventDefault();
        if (busy || empty) return;
        setBusy(true);
        try {
            await createManageBanner(eventID, {Text: text.trim(), LinkURL: "", LinkLabel: "", Level: "info", ActiveFrom: null, ActiveTo: null, Dismissible: true, Audience: "participants", IsActive: true});
            onDone();
        } catch (failure) { toastFailure(failure, t("manage.now.announceFailed")); }
        finally { setBusy(false); }
    }
    return <DialogModal open onClose={onClose} title={t("manage.now.announce")}
        footer={<><button type="button" className="ib-btn" onClick={onClose}>{t("common.cancel")}</button><EventButton type="submit" form="now-announce" className="ib-btn ib-btn--primary" disabled={empty} busy={busy} busyLabel={t("common.busy.saving")}>{t("manage.now.announceConfirm")}</EventButton></>}>
        <form method="post" id="now-announce" className="event-now__extend" onSubmit={event => void submit(event)} noValidate>
            <label><span>{t("manage.now.announceText")}</span><textarea className="ib-input" rows={4} maxLength={BANNER_TEXT_MAX} value={text} aria-describedby="now-announce-who" onChange={event => setText(event.target.value)} /></label>
            <p className="ib-field__hint" id="now-announce-who">{t("manage.now.announceWho")}</p>
        </form>
    </DialogModal>;
}

"use client";

import {savedToast} from "@/components/ui/feedback";
import { useT } from "@/i18n/useT"
import {useState} from "react";
import {extendRun, type RunState} from "@/api/manageRun";
import {DialogModal} from "@/components/event/DialogModal";
import {EventButton} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";
import {addMinutes, timeLabel} from "./nowModel";

const MINUTES = [15, 30, 60, 120];

// «Продовжити на…»: the end of the part moves later for everybody; the new end shows before it is confirmed.
export function ExtendDialog({eventID, partID, end, now, onClose, onDone}: {eventID: string; partID: string | null; end: string; now: number; onClose: () => void; onDone: (state: RunState) => void}) {
    const t = useT()
    const [minutes, setMinutes] = useState(30);
    const [busy, setBusy] = useState(false);
    const next = addMinutes(end, minutes);
    async function submit(event: React.FormEvent) {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
            const next = await extendRun(eventID, {PartID: partID, Minutes: minutes});
            savedToast(t, "saved.runEnd");
            onDone(next);
        }
        catch (failure) { toastFailure(failure, t("manage.now.extendFailed")); }
        finally { setBusy(false); }
    }
    return <DialogModal open onClose={onClose} title={t("manage.now.extend")}
        footer={<><button type="button" className="ib-btn" onClick={onClose}>{t("common.cancel")}</button><EventButton type="submit" form="now-extend" className="ib-btn ib-btn--primary" busy={busy} busyLabel={t("common.busy.saving")}>{t("manage.now.extendConfirm")}</EventButton></>}>
        <form method="post" id="now-extend" className="event-now__extend" onSubmit={event => void submit(event)} noValidate>
            <div className="ib-seg" role="group" aria-label={t("manage.now.extendBy")}>{MINUTES.map(value => <button key={value} type="button" aria-pressed={minutes === value} onClick={() => setMinutes(value)}>{t(value >= 60 ? "manage.now.hours" : "manage.now.minutes", {count: value >= 60 ? value / 60 : value})}</button>)}</div>
            <p className="event-now__newend">{t("manage.now.newEnd")} <span className="ib-num">{timeLabel(end, now)}</span> → <b className="ib-num">{timeLabel(next, now)}</b></p>
        </form>
    </DialogModal>;
}

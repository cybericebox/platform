"use client";

import { useT } from "@/i18n/useT"
import {useState, type FormEvent} from "react";
import {toast} from "react-hot-toast";
import {apiErrorText} from "@/api/apiErrors";
import {extendStage, type ManageStage} from "@/api/manageStages";
import {ManageDialog} from "@/components/event/manage/invites/ManageDialog";
import {EventButton} from "@/components/ui/EventButton";
import {formatDateTime} from "@/utils/dateTime";

export const MAX_EXTEND_MINUTES = 720;

// “Extend”: moves the end of an open stage later for every team (1..720 minutes).
export function StageExtend({eventID, stage, onDone}: {eventID: string; stage: ManageStage; onDone: () => void}) {
    const t = useT()
    const [open, setOpen] = useState(false);
    const [minutes, setMinutes] = useState("15");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const value = Number(minutes);
    const valid = minutes.trim() !== "" && Number.isInteger(value) && value >= 1 && value <= MAX_EXTEND_MINUTES;
    const [touched, setTouched] = useState(false);

    async function submit(event: FormEvent) {
        event.preventDefault();
        setTouched(true);
        if (!valid || saving) return;
        setSaving(true);
        setError("");
        try {
            await extendStage(eventID, stage.ID, value);
            toast.success(t("manage.stages.extend.done", {name: stage.Name}));
            setOpen(false);
            onDone();
        } catch (failure) {setError(apiErrorText(failure, t("manage.stages.extend.failed")));}
        finally {setSaving(false);}
    }

    return <>
        <button type="button" className="ib-btn" onClick={() => {setError(""); setTouched(false); setOpen(true);}}>{t("manage.stages.extend")}</button>
        {open && <ManageDialog open onOpenChange={next => {if (!next && !saving) setOpen(false);}} title={t("manage.stages.extend.title", {name: stage.Name})} description={t("manage.stages.extend.description")} onSubmit={event => void submit(event)}
            footer={<>
                <button type="button" className="ib-btn" onClick={() => setOpen(false)} disabled={saving}>{t("common.cancel")}</button>
                <EventButton type="submit" className="ib-btn ib-btn--primary" busy={saving} busyLabel={t("manage.stages.extend.busy")}>{t("manage.stages.extend")}</EventButton>
            </>}>
            <div className="event-manage-field">
                <label htmlFor={`stage-extend-${stage.ID}`}>{t("manage.stages.extend.minutes")}</label>
                <input id={`stage-extend-${stage.ID}`} className="event-manage-input" type="number" inputMode="numeric" min={1} max={MAX_EXTEND_MINUTES} step={1} value={minutes} disabled={saving} autoFocus
                    aria-invalid={(touched && !valid) || undefined} aria-describedby={touched && !valid ? `stage-extend-${stage.ID}-error` : undefined} onChange={change => setMinutes(change.target.value)} />
                {touched && !valid && <p id={`stage-extend-${stage.ID}-error`} className="event-manage-validation" role="alert">{t("manage.stages.extend.invalid", {max: MAX_EXTEND_MINUTES})}</p>}
            </div>
            {valid && Number.isFinite(Date.parse(stage.ClosesAt)) && <p className="event-stage__lead" role="status">{t("manage.stages.extend.newEnd", {time: formatDateTime(Date.parse(stage.ClosesAt) + value * 60_000)})}</p>}
            {error && <p className="event-manage-validation" role="alert">{error}</p>}
        </ManageDialog>}
    </>;
}

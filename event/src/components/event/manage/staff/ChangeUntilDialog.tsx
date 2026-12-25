"use client";

import { useT } from "@/i18n/useT"
import {useState, type FormEvent} from "react";
import {toast} from "react-hot-toast";
import {apiErrorText} from "@/api/apiErrors";
import {changeStaffUntil, type StaffItem} from "@/api/manageStaff";
import {ManageDialog} from "@/components/event/manage/invites/ManageDialog";
import {isoOf, localDateTime} from "@/components/event/manage/stagesModel";
import {EventButton} from "@/components/ui/EventButton";
import {EventDateTimePicker} from "@/components/ui/EventDateTimePicker";
import {roleLabel, whoOf} from "./staffModel";

// «Змінити термін»: a new end, or none (the picker is cleared).
export function ChangeUntilDialog({eventID, item, onClose, onChanged}: {eventID: string; item: StaffItem; onClose: () => void; onChanged: () => Promise<void> | void}) {
    const t = useT()
    const [until, setUntil] = useState(localDateTime(item.Until));
    const [invalid, setInvalid] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    // A time that is not in the future is refused beside its field; checked when asked to save and again as it is corrected.
    const refused = (value: string) => {const at = isoOf(value); return value !== "" && (at === null || new Date(at).getTime() <= Date.now());};

    async function submit(event: FormEvent) {
        event.preventDefault();
        const bad = refused(until);
        setInvalid(bad);
        if (bad || saving) return;
        setSaving(true);
        setError("");
        try {
            await changeStaffUntil(eventID, item.ID, isoOf(until));
            toast.success(t("manage.staff.untilSaved"));
            await onChanged();
            onClose();
        } catch (failure) {setError(apiErrorText(failure, t("manage.staff.untilFailed")));}
        finally {setSaving(false);}
    }

    return <ManageDialog open onOpenChange={next => {if (!next && !saving) onClose();}} title={t("manage.staff.changeUntil")} description={`${whoOf(item)} · ${roleLabel(item.Role)}`} size="sm" onSubmit={event => void submit(event)}
        footer={<>
            <button type="button" className="ib-btn" onClick={onClose} disabled={saving}>{t("common.cancel")}</button>
            <EventButton type="submit" className="ib-btn ib-btn--primary" busy={saving} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton>
        </>}>
        <div className="staff-form">
            <div className="event-manage-field"><label htmlFor="staff-change-until">{t("manage.staff.until")}</label>
                <EventDateTimePicker id="staff-change-until" ariaLabel={t("manage.staff.until")} value={until} onChange={value => {setUntil(value); if (invalid) setInvalid(refused(value));}} allowClear placeholder={t("manage.staff.noEnd")} disabled={saving}
                    aria-invalid={invalid || undefined} aria-describedby={invalid ? "staff-change-error" : undefined} />
                {invalid && <p id="staff-change-error" className="event-manage-validation" role="alert">{t("manage.staff.untilInvalid")}</p>}</div>
            {error && <p className="event-manage-validation" role="alert">{error}</p>}
        </div>
    </ManageDialog>;
}

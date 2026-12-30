"use client";

import { useT } from "@/i18n/useT"
import {useState, type FormEvent} from "react";
import {toast} from "react-hot-toast";
import {errorDetailCode} from "@/api/apiErrors";
import {apiErrorText} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import {addStaff, staffError} from "@/api/manageStaff";
import {PersonField} from "@ui/people/PersonField";
import type {PersonPick} from "@ui/people/lookup";
import {ManageDialog} from "@/components/event/manage/invites/ManageDialog";
import {isoOf} from "@/components/event/manage/stagesModel";
import {EventButton} from "@/components/ui/EventButton";
import {EventDateTimePicker} from "@/components/ui/EventDateTimePicker";
import {EventSelect} from "@/components/ui/EventSelect";
import {ManageFieldHelp} from "@/components/event/manage/ManageFieldLabel";
import {hasEnd, roleHint, roleLabel} from "./staffModel";

// «Додати»: a person (found by name or address, or invited by a full address), a role and, where the role has one, the end.
// The answer is the same for an address that has an account and for one that has not; the row says the rest.
export function AddStaffDialog({eventID, roles, onClose, onAdded}: {eventID: string; roles: string[]; onClose: () => void; onAdded: () => Promise<void> | void}) {
    const t = useT()
    const [person, setPerson] = useState<PersonPick | null>(null);
    const [typed, setTyped] = useState("");
    const [role, setRole] = useState(roles[0] ?? "");
    const [until, setUntil] = useState("");
    const [touched, setTouched] = useState(false);
    const [untilBad, setUntilBad] = useState(false);
    const [saving, setSaving] = useState(false);
    // A refusal that belongs to a field stands beside it; any other stays in the dialog.
    const [fieldError, setFieldError] = useState<{field: "person" | "until"; text: string} | null>(null);
    const [error, setError] = useState("");

    // A time that is not in the future is refused beside its field; checked when asked to add and again as it is corrected.
    const refused = (value: string) => {const at = isoOf(value); return value !== "" && (at === null || new Date(at).getTime() <= Date.now());};

    async function submit(event: FormEvent) {
        event.preventDefault();
        setTouched(true);
        setFieldError(null);
        const bad = hasEnd(role) && refused(until);
        setUntilBad(bad);
        if (!person || bad || !role || saving) return;
        setSaving(true);
        setError("");
        try {
            await addStaff(eventID, {...person, Role: role, Until: hasEnd(role) ? isoOf(until) : null});
            toast.success(t("manage.staff.added"));
            await onAdded();
            onClose();
        } catch (failure) {
            const code = failure instanceof ManageApiError ? errorDetailCode(failure.code) : undefined;
            const text = apiErrorText(failure, t("manage.staff.addFailed"));
            if (code === staffError.emailInvalid || code === staffError.participant || code === staffError.ownerProtected || code === staffError.ownAccess) setFieldError({field: "person", text});
            else if (code === staffError.untilUnsupported || code === staffError.expiryInvalid) setFieldError({field: "until", text});
            else setError(text);
        } finally {setSaving(false);}
    }

    const personText = fieldError?.field === "person" ? fieldError.text : touched && !person ? t(typed.includes("@") ? "manage.people.email.invalid" : "manage.staff.personRequired") : "";
    const untilText = fieldError?.field === "until" ? fieldError.text : untilBad ? t("manage.staff.untilInvalid") : "";
    return <ManageDialog open onOpenChange={next => {if (!next && !saving) onClose();}} title={t("manage.staff.addTitle")} size="md" onSubmit={event => void submit(event)}
        footer={<>
            <button type="button" className="ib-btn" onClick={onClose} disabled={saving}>{t("common.cancel")}</button>
            <EventButton type="submit" className="ib-btn ib-btn--primary" busy={saving} busyLabel={t("common.busy.adding")}>{t("manage.staff.add")}</EventButton>
        </>}>
        <div className="staff-form staff-add">
            <div className="event-manage-field"><label htmlFor="staff-person">{t("manage.staff.person")}<span className="event-field-required" aria-label={t("manage.fields.requiredField")}>*</span></label>
                <PersonField id="staff-person" invite autoFocus disabled={saving} onChange={(next, name) => {setPerson(next); setTyped(name); setFieldError(null);}} aria-invalid={personText ? true : undefined} aria-describedby={personText ? "staff-person-error" : undefined} />
                {personText && <p id="staff-person-error" className="event-manage-validation" role="alert">{personText}</p>}</div>
            <div className="event-manage-field"><div className="event-brand-field__head"><span>{t("manage.staff.role")}<span className="event-field-required" aria-label={t("manage.fields.requiredField")}>*</span></span>{roleHint(role) && <ManageFieldHelp title={t("manage.staff.role")} help={roleHint(role)} />}</div>
                <EventSelect ariaLabel={t("manage.staff.role")} value={role} disabled={saving} onValueChange={next => {setRole(next); setFieldError(null);}} options={roles.map(item => ({value: item, label: roleLabel(item), description: roleHint(item)}))} /></div>
            {hasEnd(role) && <div className="event-manage-field"><label htmlFor="staff-until">{t("manage.staff.until")}</label>
                <EventDateTimePicker id="staff-until" ariaLabel={t("manage.staff.until")} value={until} onChange={value => {setUntil(value); setFieldError(null); if (untilBad) setUntilBad(refused(value));}} allowClear placeholder={t("manage.staff.noEnd")} disabled={saving}
                    aria-invalid={untilText ? true : undefined} aria-describedby={untilText ? "staff-until-error" : undefined} />
                {untilText && <p id="staff-until-error" className="event-manage-validation" role="alert">{untilText}</p>}</div>}
            {error && <p className="event-manage-validation" role="alert">{error}</p>}
        </div>
    </ManageDialog>;
}

"use client";

import { useT } from "@/i18n/useT"
import {useState, type FormEvent} from "react";
import {toast} from "react-hot-toast";
import {errorDetailCode} from "@/api/apiErrors";
import {apiErrorText} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import {addStaff, staffError} from "@/api/manageStaff";
import {ManageDialog} from "@/components/event/manage/invites/ManageDialog";
import {isoOf} from "@/components/event/manage/stagesModel";
import {EventButton} from "@/components/ui/EventButton";
import {EventDateTimePicker} from "@/components/ui/EventDateTimePicker";
import {EventSelect} from "@/components/ui/EventSelect";
import {hasEnd, roleLabel} from "./staffModel";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// «Додати»: an address, a role and, where the role has one, the end. The answer is the same for an address that has an account and
// for one that has not, so the page says only that it is added; the row says the rest.
export function AddStaffDialog({eventID, roles, onClose, onAdded}: {eventID: string; roles: string[]; onClose: () => void; onAdded: () => Promise<void> | void}) {
    const t = useT()
    const [email, setEmail] = useState("");
    const [role, setRole] = useState(roles[0] ?? "");
    const [until, setUntil] = useState("");
    const [touched, setTouched] = useState(false);
    const [untilBad, setUntilBad] = useState(false);
    const [saving, setSaving] = useState(false);
    // A refusal that belongs to a field stands beside it; any other stays in the dialog.
    const [fieldError, setFieldError] = useState<{field: "email" | "until"; text: string} | null>(null);
    const [error, setError] = useState("");

    const address = email.trim();
    const emailInvalid = !emailPattern.test(address);
    // A time that is not in the future is refused beside its field; checked when asked to add and again as it is corrected.
    const refused = (value: string) => {const at = isoOf(value); return value !== "" && (at === null || new Date(at).getTime() <= Date.now());};

    async function submit(event: FormEvent) {
        event.preventDefault();
        setTouched(true);
        setFieldError(null);
        const bad = hasEnd(role) && refused(until);
        setUntilBad(bad);
        if (emailInvalid || bad || !role || saving) return;
        setSaving(true);
        setError("");
        try {
            await addStaff(eventID, {Email: address, Role: role, Until: hasEnd(role) ? isoOf(until) : null});
            toast.success(t("manage.staff.added"));
            await onAdded();
            onClose();
        } catch (failure) {
            const code = failure instanceof ManageApiError ? errorDetailCode(failure.code) : undefined;
            const text = apiErrorText(failure, t("manage.staff.addFailed"));
            if (code === staffError.emailInvalid || code === staffError.participant || code === staffError.ownerProtected || code === staffError.ownAccess) setFieldError({field: "email", text});
            else if (code === staffError.untilUnsupported || code === staffError.expiryInvalid) setFieldError({field: "until", text});
            else setError(text);
        } finally {setSaving(false);}
    }

    const emailText = fieldError?.field === "email" ? fieldError.text : touched && emailInvalid ? t("manage.staff.emailInvalid") : "";
    const untilText = fieldError?.field === "until" ? fieldError.text : untilBad ? t("manage.staff.untilInvalid") : "";
    return <ManageDialog open onOpenChange={next => {if (!next && !saving) onClose();}} title={t("manage.staff.add")} size="sm" onSubmit={event => void submit(event)}
        footer={<>
            <button type="button" className="ib-btn" onClick={onClose} disabled={saving}>{t("common.cancel")}</button>
            <EventButton type="submit" className="ib-btn ib-btn--primary" busy={saving} busyLabel={t("common.busy.adding")}>{t("manage.staff.add")}</EventButton>
        </>}>
        <div className="staff-form">
            <div className="event-manage-field"><label htmlFor="staff-email">{t("manage.staff.email")}</label>
                <input id="staff-email" className="event-manage-input" type="email" autoComplete="off" value={email} maxLength={254} onChange={event => {setEmail(event.target.value); setFieldError(null);}}
                    aria-invalid={emailText ? true : undefined} aria-describedby={emailText ? "staff-email-error" : undefined} />
                {emailText && <p id="staff-email-error" className="event-manage-validation" role="alert">{emailText}</p>}</div>
            <div className="event-manage-field"><span className="event-manage-field__label">{t("manage.staff.role")}</span>
                <EventSelect ariaLabel={t("manage.staff.role")} value={role} options={roles.map(item => ({value: item, label: roleLabel(item)}))} onValueChange={next => {setRole(next); setFieldError(null);}} /></div>
            {hasEnd(role) && <div className="event-manage-field"><label htmlFor="staff-until">{t("manage.staff.until")}</label>
                <EventDateTimePicker id="staff-until" ariaLabel={t("manage.staff.until")} value={until} onChange={value => {setUntil(value); setFieldError(null); if (untilBad) setUntilBad(refused(value));}} allowClear placeholder={t("manage.staff.noEnd")} disabled={saving}
                    aria-invalid={untilText ? true : undefined} aria-describedby={untilText ? "staff-until-error" : undefined} />
                {untilText && <p id="staff-until-error" className="event-manage-validation" role="alert">{untilText}</p>}</div>}
            {error && <p className="event-manage-validation" role="alert">{error}</p>}
        </div>
    </ManageDialog>;
}

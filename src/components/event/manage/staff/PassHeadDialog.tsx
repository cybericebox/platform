"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import {toast} from "react-hot-toast";
import {apiErrorText} from "@/api/apiErrors";
import {passHead} from "@/api/manageStaff";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// «Передати захід»: the owner names the next one and leaves the team; everybody else keeps their rights. An address
// without an account is invited and nothing changes until it signs in.
export function PassHeadDialog({eventID, ownerEmail, onClose, onPassed, onInvited}: {eventID: string; ownerEmail: string; onClose: () => void; onPassed: () => void; onInvited: () => Promise<void> | void}) {
    const t = useT()
    const [email, setEmail] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const address = email.trim();
    const invalid = address !== "" && !emailPattern.test(address);

    async function confirm() {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            const {Pending} = await passHead(eventID, {Email: address});
            if (Pending) {
                toast.success(t("manage.staff.head.invited", {email: address}));
                await onInvited();
                onClose();
            } else onPassed();
        } catch (failure) {setError(apiErrorText(failure, t("manage.staff.head.failed")));}
        finally {setBusy(false);}
    }

    return <ConfirmDialog open tone="danger" onCancel={onClose} title={t("manage.staff.head.title")} description={t("manage.staff.head.body", {email: ownerEmail})}
        confirmLabel={t("manage.staff.head.pass")} busyLabel={t("common.busy.saving")} busy={busy} disabled={address === "" || invalid} onConfirm={() => void confirm()}>
        <div className="staff-form">
            <div className="event-manage-field"><label htmlFor="head-email">{t("manage.staff.head.email")}</label>
                <input id="head-email" className="event-manage-input" type="email" autoComplete="off" value={email} maxLength={254} disabled={busy}
                    onChange={event => {setEmail(event.target.value); setError("");}} aria-invalid={invalid || error ? true : undefined} aria-describedby={invalid || error ? "head-email-error" : undefined} />
                {(invalid || error) && <p id="head-email-error" className="event-manage-validation" role="alert">{error || t("manage.staff.emailInvalid")}</p>}</div>
        </div>
    </ConfirmDialog>;
}

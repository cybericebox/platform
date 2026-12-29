"use client";

import { useT } from "@/i18n/useT"
import {useId, useState, type FormEvent} from "react";
import {apiErrorText} from "@/api/apiErrors";
import {changeInvitationEmail, replaceTeamMember} from "@/api/managePeople";
import {EventButton} from "@/components/ui/EventButton";
import {ManageDialog} from "../invites/ManageDialog";
import type {Person, Team} from "./peopleModel";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Correct the address of a person who has not answered: the place moves to the new address (team and captaincy stay) and the
// letter goes again at once; the old link stops working. One field, one button.
export function ChangeEmailDialog({eventID, person, onClose, onDone}: {eventID: string; person: Person; onClose: () => void; onDone: () => Promise<void>}) {
    const t = useT()
    const id = useId();
    const [email, setEmail] = useState(person.email);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const value = email.trim();
        if (!emailPattern.test(value)) {setError(t("manage.people.email.invalid")); return;}
        if (value.toLowerCase() === person.email.toLowerCase()) {setError(t("manage.people.email.same")); return;}
        setBusy(true); setError("");
        try {
            await changeInvitationEmail(eventID, person.id, value);
            await onDone();
            onClose();
        } catch (failure) {
            setError(apiErrorText(failure, t("manage.people.email.failed")));
        } finally {setBusy(false);}
    }
    return <ManageDialog open onOpenChange={open => {if (!open && !busy) onClose();}} title={t("manage.people.email.title")} description={t("manage.people.email.description", {email: person.email})}
        onSubmit={event => void submit(event)}
        footer={<>
            <button className="ib-btn" type="button" onClick={onClose} disabled={busy}>{t("common.cancel")}</button>
            <EventButton className="ib-btn ib-btn--primary" type="submit" busy={busy} busyLabel={t("manage.people.email.busy")}>{t("manage.people.email.submit")}</EventButton>
        </>}>
        <div className="ib-field">
            <label className="ib-field__label" htmlFor={`${id}-email`}>{t("manage.people.email.label")}</label>
            <input id={`${id}-email`} className="ib-input" type="email" inputMode="email" autoComplete="off" autoFocus value={email} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}
                onChange={event => {setEmail(event.target.value); setError("");}} />
            {error && <p className="ib-field__error" id={`${id}-error`} role="alert">{error}</p>}
        </div>
    </ManageDialog>;
}

// Replace a person in a team: who goes out is fixed, the address of who comes in is the one field. The place, the captain's
// seat and the team's limits stay; the one who goes out loses the stands and the VPN of the event at once.
export function ReplaceMemberDialog({eventID, team, person, onClose, onDone}: {eventID: string; team: Team; person: Person; onClose: () => void; onDone: () => Promise<void>}) {
    const t = useT()
    const id = useId();
    const [email, setEmail] = useState("");
    const [first, setFirst] = useState("");
    const [last, setLast] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const value = email.trim();
        if (!emailPattern.test(value)) {setError(t("manage.people.email.invalid")); return;}
        setBusy(true); setError("");
        try {
            await replaceTeamMember(eventID, team.id, person.id, {Email: value, FirstName: first.trim() || undefined, LastName: last.trim() || undefined});
            await onDone();
            onClose();
        } catch (failure) {
            setError(apiErrorText(failure, t("manage.people.replace.failed")));
        } finally {setBusy(false);}
    }
    return <ManageDialog open onOpenChange={open => {if (!open && !busy) onClose();}} title={t("manage.people.replace.title")} subject={team.name}
        description={t("manage.people.replace.description", {name: person.name || person.email})} onSubmit={event => void submit(event)}
        footer={<>
            <button className="ib-btn" type="button" onClick={onClose} disabled={busy}>{t("common.cancel")}</button>
            <EventButton className="ib-btn ib-btn--primary" type="submit" busy={busy} busyLabel={t("manage.people.replace.busy")}>{t("manage.people.replace.submit")}</EventButton>
        </>}>
        <div className="ib-field">
            <label className="ib-field__label" htmlFor={`${id}-email`}>{t("manage.people.replace.email")}</label>
            <input id={`${id}-email`} className="ib-input" type="email" inputMode="email" autoComplete="off" autoFocus value={email} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}
                onChange={event => {setEmail(event.target.value); setError("");}} />
            {error && <p className="ib-field__error" id={`${id}-error`} role="alert">{error}</p>}
        </div>
        <div className="ib-field">
            <label className="ib-field__label" htmlFor={`${id}-first`}>{t("manage.people.replace.firstName")}</label>
            <input id={`${id}-first`} className="ib-input" autoComplete="off" value={first} onChange={event => setFirst(event.target.value)} />
        </div>
        <div className="ib-field">
            <label className="ib-field__label" htmlFor={`${id}-last`}>{t("manage.people.replace.lastName")}</label>
            <input id={`${id}-last`} className="ib-input" autoComplete="off" value={last} onChange={event => setLast(event.target.value)} />
        </div>
        <p className="ib-field__hint">{team.captainID === person.id ? t("manage.people.replace.captainNote") : t("manage.people.replace.note")}</p>
    </ManageDialog>;
}

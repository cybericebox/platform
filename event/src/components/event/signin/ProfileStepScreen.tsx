"use client";

import { useT } from "@/i18n/useT"
import {useEffect, useRef, useState, type FormEvent} from "react";
import {useQuery} from "@tanstack/react-query";
import {completeProfileStep, EntryCodeError, getProfileStep, type ProfileStep} from "@/api/entryCode";
import {signOut} from "@/api/authAPI";
import {apiErrorText} from "@/api/apiErrors";
import type {PublicEventInfo} from "@/types/publicEventInfo";
import {DialogModal} from "@/components/event/DialogModal";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventButton} from "@/components/ui/EventButton";
import { tRich } from "@/i18n/t";
import {cfg, type SettingName} from "@/utils/settings";

// The documents a person may be asked to accept, with the address the installation gives for each.
const DOCUMENTS: Record<string, {label: string; setting: SettingName}> = {
    terms: {label: "signIn.step.terms", setting: "terms-url"},
    privacy: {label: "signIn.step.privacy", setting: "privacy-url"},
};

// The one step of an account that has not been set up: a name where it is empty and the documents, then the page the
// person wanted. Until then the event shows nothing else and only signing out leaves.
export function ProfileStepScreen({event}: {event: PublicEventInfo}) {
    const t = useT()
    const step = useQuery({queryKey: ["event-profile-step"], queryFn: getProfileStep, retry: false, refetchOnWindowFocus: false, gcTime: 0});
    const [leaving, setLeaving] = useState(false);
    const [leaveError, setLeaveError] = useState("");

    async function leave() {
        setLeaving(true);
        setLeaveError("");
        try {
            await signOut();
            // A full load on purpose: nothing of the ended session stays in memory.
            window.location.replace("/");
        } catch (failure) {
            setLeaveError(apiErrorText(failure, t("account.signOutFailed")));
            setLeaving(false);
        }
    }

    return <DialogModal open onClose={() => {}} closable={false} title={t("signIn.step.title")}>
        {step.isPending ? <EventLoading event={event} />
            : step.isError ? <EventLoadError message={t("signIn.step.loadFailed")} error={step.error} onRetry={() => void step.refetch()} />
            : <StepForm step={step.data} />}
        <EventButton className="ib-btn ib-btn--ghost ib-btn--sm event-signin__leave" busy={leaving} busyLabel={t("signIn.step.leaving")} onClick={() => void leave()}>{t("accountMenu.signOut")}</EventButton>
        {leaveError && <p className="ib-form__error" role="alert">{leaveError}</p>}
    </DialogModal>;
}

function StepForm({step}: {step: ProfileStep}) {
    const t = useT()
    const [firstName, setFirstName] = useState(step.FirstName);
    const [lastName, setLastName] = useState(step.LastName);
    const [errors, setErrors] = useState<{first?: string; last?: string}>({});
    const [error, setError] = useState("");
    const [working, setWorking] = useState(false);
    const form = useRef<HTMLFormElement>(null);
    // The dialog took the focus while the step was loading: hand it to the first thing to fill or press.
    useEffect(() => {
        const frame = requestAnimationFrame(() => form.current?.querySelector<HTMLElement>("input, button[type=submit]")?.focus());
        return () => cancelAnimationFrame(frame);
    }, []);

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (working) return;
        const next = {first: firstName.trim() ? undefined : t("signIn.step.firstNameRequired"), last: lastName.trim() ? undefined : t("signIn.step.lastNameRequired")};
        setErrors(next);
        setError("");
        if (next.first || next.last) {
            document.getElementById(next.first ? "step-first-name" : "step-last-name")?.focus();
            return;
        }
        setWorking(true);
        try {
            await completeProfileStep({FirstName: firstName.trim(), LastName: lastName.trim(), AcceptedDocuments: step.Documents});
            window.location.reload();
        } catch (failure) {
            // The step is already taken (another tab): the page itself answers.
            if (failure instanceof EntryCodeError && failure.status === 409) return window.location.reload();
            setError(apiErrorText(failure, t("signIn.step.failed")));
            setWorking(false);
        }
    }

    const field = (id: string, label: string, value: string, set: (value: string) => void, problem: string | undefined, autoComplete: string) => <div className="ib-field">
        <label className="ib-field__label" htmlFor={id}>{label}</label>
        <input id={id} className="ib-input" value={value} maxLength={100} autoComplete={autoComplete} aria-invalid={!!problem || undefined} aria-describedby={problem ? `${id}-error` : undefined}
            onChange={event => {set(event.target.value); setErrors({}); setError("");}} />
        {problem && <p className="ib-field__error" id={`${id}-error`} role="alert">{problem}</p>}
    </div>;

    const links = step.Documents.flatMap(name => {
        const listed = DOCUMENTS[name];
        if (!listed) return [];
        // Read in the browser: this form exists only there.
        const href = cfg(listed.setting);
        return [{name, node: href ? <a className="ib-link" href={href} target="_blank" rel="noopener noreferrer">{t(listed.label)}</a> : <>{t(listed.label)}</>}];
    });

    return <form method="post" ref={form} className="ib-form" noValidate onSubmit={event => void submit(event)}>
        {!step.FirstName && field("step-first-name", t("signIn.step.firstName"), firstName, setFirstName, errors.first, "given-name")}
        {!step.LastName && field("step-last-name", t("signIn.step.lastName"), lastName, setLastName, errors.last, "family-name")}
        {links.length > 0 && <p className="event-signin__documents">{links.length === 1
            ? tRich("signIn.step.acceptOne", {document: links[0].node})
            : tRich("signIn.step.acceptTwo", {first: links[0].node, second: links[1].node})}</p>}
        {error && <p className="ib-form__error" role="alert">{error}</p>}
        <EventButton className="ib-btn ib-btn--primary" type="submit" busy={working} busyLabel={t("signIn.step.busy")}>{t("signIn.step.submit")}</EventButton>
    </form>;
}

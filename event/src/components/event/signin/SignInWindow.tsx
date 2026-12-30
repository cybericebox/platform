"use client";

import { useT } from "@/i18n/useT"
import {useEffect, useRef, useState, type FormEvent} from "react";
import {EntryCodeError, signInByCode} from "@/api/entryCode";
import {ApiErrorCode, apiErrorText} from "@/api/apiErrors";
import {DialogModal} from "@/components/event/DialogModal";
import {EventButton} from "@/components/ui/EventButton";
import {codeCaret, formatEntryCode, isWholeEntryCode} from "./entryCodeText";

// The one sign-in window of an event with entry codes: the code first, the account below it.
// A code that works reloads the page, so the person lands where they were going.
export function SignInWindow({open, onClose, accountHref}: {open: boolean; onClose: () => void; accountHref: string}) {
    const t = useT()
    return <DialogModal open={open} onClose={onClose} title={t("signIn.window.title")}>
        <CodeForm accountHref={accountHref} />
    </DialogModal>;
}

function CodeForm({accountHref}: {accountHref: string}) {
    const t = useT()
    const [code, setCode] = useState("");
    const [error, setError] = useState("");
    const [working, setWorking] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    // The dialog opens after this form is mounted and takes the focus itself: the field is focused one frame later.
    useEffect(() => {
        const frame = requestAnimationFrame(() => input.current?.focus());
        return () => cancelAnimationFrame(frame);
    }, []);

    function change(element: HTMLInputElement) {
        const next = formatEntryCode(element.value);
        const caret = codeCaret(element.value, element.selectionStart ?? element.value.length);
        element.value = next;
        element.setSelectionRange(caret, caret);
        setCode(next);
        setError("");
    }

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (working) return;
        if (!isWholeEntryCode(code)) {
            setError(t("signIn.code.incomplete"));
            input.current?.focus();
            return;
        }
        setWorking(true);
        setError("");
        try {
            await signInByCode(code);
            window.location.reload();
        } catch (failure) {
            const refusal = failure instanceof EntryCodeError ? failure : null;
            setError(refusal?.code === ApiErrorCode.EventCodeWrong ? t("signIn.code.wrong")
                : refusal?.code === ApiErrorCode.EventCodeOff ? t("signIn.code.off")
                : apiErrorText(failure, t("signIn.code.failed")));
            setWorking(false);
            input.current?.focus();
        }
    }

    return <form method="post" className="ib-form event-signin" noValidate onSubmit={event => void submit(event)}>
        <div className="ib-field">
            <label className="ib-field__label" htmlFor="entry-code">{t("signIn.code.label")}</label>
            <input ref={input} id="entry-code" className="ib-input event-signin__code" type="text" value={code} onChange={event => change(event.target)}
                placeholder="XXXX-XXXX" autoComplete="one-time-code" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
                aria-invalid={!!error || undefined} aria-describedby={error ? "entry-code-error" : undefined} />
            {error && <p className="ib-field__error" id="entry-code-error" role="alert">{error}</p>}
        </div>
        <EventButton className="ib-btn ib-btn--primary" type="submit" busy={working} busyLabel={t("signIn.code.busy")}>{t("account.signIn")}</EventButton>
        <a className="ib-link event-signin__account" href={accountHref}>{t("signIn.account")}</a>
    </form>;
}

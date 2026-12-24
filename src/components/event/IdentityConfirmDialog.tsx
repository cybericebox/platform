"use client";

import { useT } from "@/i18n/useT"
import {useCallback, useEffect, useRef, useState} from "react";
import {confirmMethods, getStepUpStatus, loadStepUp, passkeyPage, recoveryPage, stepUp, StepUpError, stepUpFresh, type ConfirmMethod} from "@/api/stepUp";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {PasswordInput} from "@/components/ui/PasswordInput";
import {apiErrorText} from "@/i18n/apiError";
import {registerIdentityConfirm} from "@/lib/identityConfirm";
import {idOrigin} from "@/utils/origins";
import {EventLoadError} from "./EventLoadError";
import {EventLoading} from "./EventLoading";
import {ConfirmPicture} from "@/components/state-pictures/StatePicture";

// Detail codes. A sign-in too old for an account without a password: only a new one confirms.
const REAUTH_REQUIRED = 429;
// Refusals that belong to the typed code or password.
const FIELD_ERRORS = [410, 3802, 3808, 3811];

type Loaded = Awaited<ReturnType<typeof loadStepUp>>;

/** How long the confirmed picture stays before the dialog closes; the held request goes on at once. */
export const CONFIRMED_MS = 700;

/**
 * "Confirm it is you", over whatever the person was doing: a request answered with STEP_UP_REQUIRED opens it
 * (lib/identityConfirm) and goes on by itself after the confirmation. Mounted once, in the root layout.
 */
export function IdentityConfirmDialog() {
    const t = useT()
    const [open, setOpen] = useState(false);
    const [data, setData] = useState<Loaded | null>(null);
    const [loadError, setLoadError] = useState<unknown>(null);
    const [chosen, setChosen] = useState<ConfirmMethod | null>(null);
    const [value, setValue] = useState("");
    const [error, setError] = useState<{text: string; field: boolean} | null>(null);
    const [busy, setBusy] = useState(false);
    const settle = useRef<((confirmed: boolean) => void) | null>(null);
    const [confirmed, setConfirmed] = useState(false);
    const closingRef = useRef<ReturnType<typeof setTimeout>>(undefined);

    // closing forgets what was typed
    const close = useCallback((confirmed: boolean) => {
        setOpen(false);
        setValue("");
        setError(null);
        settle.current?.(confirmed);
        settle.current = null;
    }, []);
    const cancel = useCallback(() => close(false), [close]);

    // The request that was waiting goes on; the dialog stays for a moment to show that it is done.
    const done = useCallback(() => {
        settle.current?.(true);
        settle.current = null;
        setBusy(true);
        setConfirmed(true);
        closingRef.current = setTimeout(() => {setBusy(false); close(true);}, CONFIRMED_MS);
    }, [close]);

    const load = useCallback(async () => {
        setLoadError(null);
        try {setData(await loadStepUp());} catch (cause) {setLoadError(cause);}
    }, []);

    useEffect(() => {
        const unregister = registerIdentityConfirm(() => new Promise<boolean>(resolve => {
            settle.current = resolve;
            // every time from nothing: the factors may have changed since, and a typed code is good once
            setData(null);
            setChosen(null);
            setValue("");
            setError(null);
            clearTimeout(closingRef.current);
            setConfirmed(false);
            setBusy(false);
            setOpen(true);
            void load();
        }));
        return () => {unregister(); clearTimeout(closingRef.current); settle.current?.(false); settle.current = null;};
    }, [load]);

    // Confirmed in another tab (the passkey): back here, go on by itself.
    useEffect(() => {
        if (!open) return;
        const check = () => {getStepUpStatus().then(status => {if (settle.current && stepUpFresh(status)) done();}, () => undefined);};
        window.addEventListener("focus", check);
        return () => window.removeEventListener("focus", check);
    }, [open, done]);

    const methods = data ? confirmMethods(data.status) : [];
    const method = chosen && methods.includes(chosen) ? chosen : methods[0] ?? null;
    const needsPassword = method === "password" && data?.hasPassword;
    const ready = method === "passkey" || (method === "totp" ? value.length === 6 : method === "password" && (!needsPassword || value !== ""));

    async function submit() {
        if (!method || !ready || busy) return;
        if (method === "passkey") {
            window.open(passkeyPage(idOrigin, window.location.href), "_blank", "noopener");
            return;
        }
        setBusy(true);
        setError(null);
        try {
            await stepUp(method, value);
            done();
        } catch (cause) {
            const code = cause instanceof StepUpError ? cause.code : undefined;
            if (code === REAUTH_REQUIRED) {
                window.location.assign(recoveryPage(idOrigin, window.location.href));
                return;
            }
            setError({text: apiErrorText(cause), field: FIELD_ERRORS.includes(code ?? 0)});
            setBusy(false);
        }
    }

    const fieldError = error?.field ? error.text : null;
    const fieldProps = {
        id: "identity-value", value, disabled: busy, autoFocus: true,
        "aria-invalid": fieldError ? true : undefined, "aria-describedby": fieldError ? "identity-value-error" : undefined,
    };

    return <ConfirmDialog open={open} onCancel={cancel} title={t("stepUp.title")}
        confirmLabel={t(method === "passkey" ? "stepUp.submitPasskey" : "stepUp.submit")} busyLabel={t("stepUp.confirming")} busy={busy}
        disabled={!data || !ready} error={error && !error.field ? error.text : null} onConfirm={() => {void submit();}}>
        {open && (loadError ? <EventLoadError compact message={t("stepUp.loadError")} error={loadError} onRetry={() => {void load();}} />
            : !data ? <EventLoading compact />
            : <form className="event-confirm__identity" onSubmit={event => {event.preventDefault(); void submit();}}>
                {method && <ConfirmPicture kind={method} ok={confirmed} />}
                {methods.length > 1 && <div className="event-confirm__methods" role="radiogroup" aria-label={t("stepUp.methods")}>
                    {methods.map(m => <label key={m}><input type="radio" name="identity-method" checked={method === m} disabled={busy} onChange={() => {setChosen(m); setValue(""); setError(null);}} /><span>{t(`stepUp.method.${m}`)}</span></label>)}
                </div>}
                {(method === "totp" || needsPassword) && <div className="event-manage-field">
                    <label htmlFor="identity-value">{t(method === "totp" ? "stepUp.code" : "stepUp.password")}</label>
                    {method === "totp"
                        ? <input {...fieldProps} className="event-manage-input" inputMode="numeric" autoComplete="one-time-code" onChange={event => {setValue(event.target.value.replace(/\D/g, "").slice(0, 6)); setError(null);}} />
                        : <PasswordInput {...fieldProps} autoComplete="current-password" onChange={event => {setValue(event.target.value); setError(null);}} />}
                    {fieldError && <p id="identity-value-error" className="event-manage-validation" role="alert">{fieldError}</p>}
                </div>}
                {method === "passkey" && <p className="event-confirm__hint">{t("stepUp.passkeyHint")}</p>}
                {method === "password" && !data.hasPassword && <p className="event-confirm__hint">{t("stepUp.recentSignInHint")}</p>}
                {data.status.HasSecondFactor && <p className="event-confirm__hint"><a className="ib-link" href={recoveryPage(idOrigin, window.location.href)}>{t("stepUp.useRecoveryCode")}</a></p>}
            </form>)}
    </ConfirmDialog>;
}

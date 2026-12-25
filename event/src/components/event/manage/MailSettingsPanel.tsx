"use client";

import { useT } from "@/i18n/useT"
import {useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useState, type FormEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {toastFailure} from "@/components/ui/toastApiError";
import {apiErrorText} from "@/api/apiErrors";
import {
    classifySMTPError, defaultPortByTLSMode, deleteEventMailSMTP, getEventMailSettings, identityError, identityFieldErrors, identityForm, identityInput,
    mailTransportLabel, maxMailNameLength, withLimitSource, withSource, putEventMailIdentity, putEventMailSMTP, smtpDraftValue, smtpError, smtpFieldErrors, smtpForm, smtpInput,
    testEventMailSMTP, tlsModeOptions, type EventMailSettings, type IdentityForm, type MailTestResult,
    type MailTLSMode, type SMTPForm,
} from "@/api/manageMail";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventSelect} from "@/components/ui/EventSelect";
import {ManageFieldLabel} from "./ManageFieldLabel";
import {MailErrorText} from "./MailJournalParts";
import {useManager} from "./ManagerShell";
import {EventButton} from "@/components/ui/EventButton";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {PasswordInput} from "@/components/ui/PasswordInput";
import {EventNumberInput} from "@/components/ui/EventNumberInput";

function errorText(error: unknown, fallback: string) {
    return apiErrorText(error, fallback);
}

export function MailSettingsPanel() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const queryKey = ["event-manage-mail", eventID];
    const query = useQuery({queryKey, queryFn: () => getEventMailSettings(eventID), refetchOnWindowFocus: false});
    const [identityDraft, setIdentityDraft] = useSessionDraftState<IdentityForm | null>("mail-identity", null, {reconcile: "storage", dirty: value => !query.data ? undefined : !!value && JSON.stringify(identityInput(value)) !== JSON.stringify(identityInput(identityForm(query.data.Identity)))});
    const [smtpDraft, setSMTPDraft] = useSessionDraftState<SMTPForm | null>("mail-smtp", null, {reconcile: "storage", serialize: smtpDraftValue, restore: smtpDraftValue, dirty: value => !query.data ? undefined : !!value && (smtpError(value) ? JSON.stringify(value) !== JSON.stringify(smtpForm(query.data.SMTP)) : JSON.stringify(smtpInput(value)) !== JSON.stringify(smtpInput(smtpForm(query.data.SMTP))))});
    // Each action busies only its own button: a pending save never disables a field
    // or another action, so editing carries on while the server answers.
    const [busy, setBusyState] = useState({identity: false, smtp: false, test: false, reset: false});
    const setBusy = (key: keyof typeof busy, value: boolean) => setBusyState(current => ({...current, [key]: value}));
    const [test, setTest] = useState<MailTestResult | null>(null);
    // A failed save stays next to its form's “Save” until the next change or save.
    const [saveFailure, setSaveFailure] = useState({identity: "", smtp: ""});
    const [confirmReset, setConfirmReset] = useState(false);
    const [resetError, setResetError] = useState("");

    if (query.isPending) return <EventLoading event={event} label={t("manage.mail.settings.loading")} />;
    if (query.isError) return <EventLoadError message={t("manage.mail.settings.loadError")} error={query.error} onRetry={() => void query.refetch()} />;

    const settings = query.data;
    const savedIdentity = identityForm(settings.Identity);
    const idForm = identityDraft ?? savedIdentity;
    const identityDirty = JSON.stringify(identityInput(idForm)) !== JSON.stringify(identityInput(savedIdentity));
    const identityInvalid = identityError(idForm);
    const identityErrors = identityDirty ? identityFieldErrors(idForm) : {};
    const inherited = settings.Inherited;
    const savedSMTP = smtpForm(settings.SMTP);
    const form = smtpDraft ?? savedSMTP;
    const smtpDirty = smtpError(form) ? JSON.stringify(form) !== JSON.stringify(savedSMTP) : JSON.stringify(smtpInput(form)) !== JSON.stringify(smtpInput(savedSMTP));
    const smtpValidation = smtpError(form);
    const smtpErrors = smtpDirty ? smtpFieldErrors(form) : {};
    // The password of a restored draft is gone: say so until one is typed or the stored one is removed.
    const retypePassword = !!form.passwordDropped && !form.password && !form.clearPassword;
    const disabled = !canManage;
    const canTest = canManage && ((!smtpDirty && !!settings.SMTP) || !smtpValidation);

    function applied(next: EventMailSettings) {
        queryClient.setQueryData(queryKey, next);
    }

    function changeSMTP(patch: Partial<SMTPForm>) {
        setSMTPDraft({...form, ...patch});
        setTest(null);
        setSaveFailure(current => current.smtp ? {...current, smtp: ""} : current);
    }

    function changeTLS(value: string) {
        const tlsMode = value as MailTLSMode;
        const other = tlsMode === "tls" ? "starttls" : "tls";
        // Follow the mode with its usual port unless a custom port was typed.
        const port = !form.port.trim() || form.port.trim() === String(defaultPortByTLSMode[other]) ? String(defaultPortByTLSMode[tlsMode]) : form.port;
        changeSMTP({tlsMode, port});
    }

    async function saveIdentity(submit: FormEvent<HTMLFormElement>) {
        submit.preventDefault();
        if (disabled || busy.identity || !identityDirty || identityInvalid) return;
        const submitted = idForm;
        setBusy("identity", true);
        setSaveFailure(current => ({...current, identity: ""}));
        try {
            applied(await putEventMailIdentity(eventID, identityInput(submitted)));
            // Edits made while the save was pending stay in the form.
            setIdentityDraft(current => current && JSON.stringify(current) !== JSON.stringify(submitted) ? current : null);
            toast.success(t("manage.mail.settings.saved"));
        } catch (error) {setSaveFailure(current => ({...current, identity: errorText(error, t("manage.mail.settings.saveError"))}));}
        finally {setBusy("identity", false);}
    }

    async function saveSMTP(submit: FormEvent<HTMLFormElement>) {
        submit.preventDefault();
        if (disabled || busy.smtp || !smtpDirty || smtpValidation) return;
        const submitted = form;
        setBusy("smtp", true);
        setSaveFailure(current => ({...current, smtp: ""}));
        try {
            applied(await putEventMailSMTP(eventID, smtpInput(submitted)));
            setSMTPDraft(current => {
                if (!current || JSON.stringify(current) === JSON.stringify(submitted)) return null;
                // Acknowledged secret operations stop being pending intent, while newer fields stay.
                return {...current, passwordDropped: false, password: current.password === submitted.password ? "" : current.password,
                    clearPassword: current.clearPassword === submitted.clearPassword ? false : current.clearPassword};
            });
            toast.success(t("manage.mail.smtp.saved"));
        } catch (error) {setSaveFailure(current => ({...current, smtp: errorText(error, t("manage.mail.smtp.saveError"))}));}
        finally {setBusy("smtp", false);}
    }

    async function runTest() {
        if (disabled || busy.test) return;
        // Typed values are tested as-is (an empty password means the stored one);
        // an untouched form with a stored SMTP tests the stored settings ({}).
        if (!canTest) return;
        const input = !smtpDirty && settings.SMTP ? null : smtpInput(form);
        setBusy("test", true);
        setTest(null);
        try {setTest(await testEventMailSMTP(eventID, input));}
        catch (error) {toastFailure(error, errorText(error, t("manage.mail.smtp.testError")));}
        finally {setBusy("test", false);}
    }

    async function resetSMTP() {
        if (disabled || busy.reset) return;
        setBusy("reset", true);
        try {
            applied(await deleteEventMailSMTP(eventID));
            setSMTPDraft(null);
            setTest(null);
            setConfirmReset(false);
            toast.success(t("manage.mail.smtp.resetDone"));
        } catch (error) {setResetError(errorText(error, t("manage.mail.smtp.resetError")));}
        finally {setBusy("reset", false);}
    }

    return <div className="event-manage-mail__panel">
        {!canManage && <p className="event-manage-notice">{t("common.viewOnly")}</p>}
        <form className="event-manage-section" onSubmit={saveIdentity} aria-labelledby="mail-sender-title">
            <div className="event-manage-section__head"><h2 id="mail-sender-title">{t("manage.mail.sender.title")}</h2><p>{t("manage.mail.sender.intro")}</p></div>
            <div className="event-manage-fields-two">
                <div className="event-manage-field">
                    <ManageFieldLabel htmlFor="mail-sender-name" title={t("manage.mail.identity.name")} help={withSource(t("manage.mail.sender.nameHelp"), settings.InheritedSources.SenderName)} />
                    <input id="mail-sender-name" className="event-manage-input" value={idForm.senderName} placeholder={inherited.Sender.Name} disabled={disabled} maxLength={maxMailNameLength} aria-invalid={!!identityErrors.senderName || undefined} aria-describedby={identityErrors.senderName ? "mail-sender-name-error" : undefined} onChange={change => setIdentityDraft({...idForm, senderName: change.target.value})} />
                    {identityErrors.senderName && <p id="mail-sender-name-error" className="event-manage-validation" role="alert">{identityErrors.senderName}</p>}
                </div>
                <div className="event-manage-field">
                    <ManageFieldLabel htmlFor="mail-sender-address" title={t("manage.mail.identity.address")} help={withSource(t("manage.mail.sender.addressHelp"), settings.InheritedSources.SenderAddress)} />
                    <input id="mail-sender-address" className="event-manage-input" type="email" value={idForm.senderAddress} placeholder={inherited.Sender.Address} disabled={disabled} maxLength={254} aria-invalid={!!identityErrors.senderAddress || undefined} aria-describedby={identityErrors.senderAddress ? "mail-sender-address-error" : undefined} onChange={change => setIdentityDraft({...idForm, senderAddress: change.target.value})} />
                    {identityErrors.senderAddress && <p id="mail-sender-address-error" className="event-manage-validation" role="alert">{identityErrors.senderAddress}</p>}
                </div>
            </div>
            <div className="event-manage-section__head"><h2 id="mail-replyto-title">{t("manage.mail.replyTo.title")}</h2><p>{t("manage.mail.replyTo.intro")}</p></div>
            <div className="event-manage-fields-two">
                <div className="event-manage-field">
                    <ManageFieldLabel htmlFor="mail-replyto-name" title={t("manage.mail.identity.name")} help={withSource(t("manage.mail.replyTo.nameHelp"), settings.InheritedSources.ReplyToName)} />
                    <input id="mail-replyto-name" className="event-manage-input" value={idForm.replyToName} placeholder={inherited.ReplyTo.Name} disabled={disabled} maxLength={maxMailNameLength} aria-invalid={!!identityErrors.replyToName || undefined} aria-describedby={identityErrors.replyToName ? "mail-replyto-name-error" : undefined} onChange={change => setIdentityDraft({...idForm, replyToName: change.target.value})} />
                    {identityErrors.replyToName && <p id="mail-replyto-name-error" className="event-manage-validation" role="alert">{identityErrors.replyToName}</p>}
                </div>
                <div className="event-manage-field">
                    <ManageFieldLabel htmlFor="mail-replyto-address" title={t("manage.mail.identity.address")} help={withSource(t("manage.mail.replyTo.addressHelp"), settings.InheritedSources.ReplyToAddress)} />
                    <input id="mail-replyto-address" className="event-manage-input" type="email" value={idForm.replyToAddress} placeholder={inherited.ReplyTo.Address} disabled={disabled} maxLength={254} aria-invalid={!!identityErrors.replyToAddress || undefined} aria-describedby={identityErrors.replyToAddress ? "mail-replyto-address-error" : undefined} onChange={change => setIdentityDraft({...idForm, replyToAddress: change.target.value})} />
                    {identityErrors.replyToAddress && <p id="mail-replyto-address-error" className="event-manage-validation" role="alert">{identityErrors.replyToAddress}</p>}
                </div>
            </div>
            <small>{t("manage.mail.identity.inheritHint")}</small>
            {!settings.PlatformConfigured && !settings.SMTP && <p className="event-manage-feedback event-manage-feedback--error" role="alert">{t("manage.mail.sender.notConfigured")}</p>}
            {canManage && <div className="event-manage-section__actions">{saveFailure.identity && <p className="event-manage-validation" role="alert">{saveFailure.identity}</p>}<EventButton saveDirty={identityDirty} className="ib-btn ib-btn--primary" type="submit" disabled={disabled || busy.identity || !!identityInvalid} busy={busy.identity} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton></div>}
        </form>

        <form className="event-manage-section" onSubmit={saveSMTP} aria-labelledby="mail-smtp-title">
            <div className="event-manage-section__head"><h2 id="mail-smtp-title">{t("manage.mail.smtp.title")}</h2><p>{settings.SMTP ? t("manage.mail.smtp.via", {host: settings.SMTP.Host, port: settings.SMTP.Port}) : t("manage.mail.smtp.notConfigured")} {t("manage.mail.smtp.fallbackNote")}</p></div>
            <div className="event-manage-mail__smtp">
                <div className="event-manage-field event-manage-mail__host">
                    <ManageFieldLabel htmlFor="mail-smtp-host" title={t("manage.mail.smtp.host")} help={t("manage.mail.smtp.hostHelp")} required />
                    <input id="mail-smtp-host" aria-invalid={!!smtpErrors.host || undefined} aria-describedby={smtpErrors.host ? "mail-smtp-host-error" : undefined} className="event-manage-input" value={form.host} placeholder="smtp.example.com" autoComplete="off" spellCheck={false} disabled={disabled} onChange={change => changeSMTP({host: change.target.value})} />
                    {smtpErrors.host && <p id="mail-smtp-host-error" className="event-manage-validation" role="alert">{smtpErrors.host}</p>}
                </div>
                <div className="event-manage-field">
                    <ManageFieldLabel htmlFor="mail-smtp-port" title={t("manage.mail.smtp.port")} help={t("manage.mail.smtp.portHelp")} required />
                    <input id="mail-smtp-port" aria-invalid={!!smtpErrors.port || undefined} aria-describedby={smtpErrors.port ? "mail-smtp-port-error" : undefined} className="event-manage-input" type="number" inputMode="numeric" min={1} max={65535} value={form.port} disabled={disabled} onChange={change => changeSMTP({port: change.target.value})} />
                    {smtpErrors.port && <p id="mail-smtp-port-error" className="event-manage-validation" role="alert">{smtpErrors.port}</p>}
                </div>
                <div className="event-manage-field">
                    <ManageFieldLabel title={t("manage.mail.smtp.encryption")} help={t("manage.mail.smtp.encryptionHelp")} />
                    <EventSelect ariaLabel={t("manage.mail.smtp.encryption")} value={form.tlsMode} options={tlsModeOptions} disabled={disabled} onValueChange={changeTLS} />
                </div>
            </div>
            <div className="event-manage-fields-two">
                <div className="event-manage-field">
                    <ManageFieldLabel htmlFor="mail-smtp-username" title={t("manage.mail.smtp.username")} help={t("manage.mail.smtp.usernameHelp")} />
                    <input id="mail-smtp-username" className="event-manage-input" value={form.username} autoComplete="off" spellCheck={false} disabled={disabled} onChange={change => changeSMTP({username: change.target.value})} />
                </div>
                <div className="event-manage-field">
                    <ManageFieldLabel htmlFor="mail-smtp-password" title={t("manage.mail.smtp.password")} help={t("manage.mail.smtp.passwordHelp")} />
                    <PasswordInput id="mail-smtp-password" aria-describedby={retypePassword ? "mail-smtp-password-retype" : undefined} value={form.password} autoComplete="new-password" placeholder={settings.SMTP?.PasswordSet && !form.clearPassword ? t("manage.mail.smtp.passwordSaved") : ""} disabled={disabled || form.clearPassword} onChange={change => changeSMTP({password: change.target.value})} />
                    {retypePassword && <p id="mail-smtp-password-retype" className="event-manage-validation event-manage-validation--warning" role="status">{t("manage.mail.smtp.passwordRetype")}</p>}
                    {settings.SMTP?.PasswordSet && <div className="event-manage-mail__password">
                        <small>{t(form.clearPassword ? "manage.mail.smtp.passwordWillClear" : "manage.mail.smtp.passwordKeep")}</small>
                        {canManage && <button className="ib-btn ib-btn--sm ib-btn--ghost" type="button" disabled={disabled} onClick={() => changeSMTP({clearPassword: !form.clearPassword, password: ""})}>{t(form.clearPassword ? "manage.mail.smtp.keepPassword" : "manage.mail.smtp.clearPassword")}</button>}
                    </div>}
                </div>
            </div>
            <div className="event-manage-fields-two">
                <div className="event-manage-field">
                    <ManageFieldLabel htmlFor="mail-smtp-max-per-second" title={t("manage.mail.smtp.maxPerSecond")} help={withLimitSource(t("manage.mail.smtp.maxPerSecondHelp"), settings.Limits.PerSecondSource)} />
                    <EventNumberInput id="mail-smtp-max-per-second" aria-invalid={!!smtpErrors.maxPerSecond || undefined} aria-describedby={smtpErrors.maxPerSecond ? "mail-smtp-max-per-second-error" : undefined} decimal value={form.maxPerSecond} placeholder={t("manage.mail.smtp.limitPlaceholder")} disabled={disabled} onChange={value => changeSMTP({maxPerSecond: value})} />
                    {smtpErrors.maxPerSecond && <p id="mail-smtp-max-per-second-error" className="event-manage-validation" role="alert">{smtpErrors.maxPerSecond}</p>}
                </div>
                <div className="event-manage-field">
                    <ManageFieldLabel htmlFor="mail-smtp-daily-quota" title={t("manage.mail.smtp.dailyQuota")} help={withLimitSource(t("manage.mail.smtp.dailyQuotaHelp"), settings.Limits.DailyQuotaSource)} />
                    <EventNumberInput id="mail-smtp-daily-quota" aria-invalid={!!smtpErrors.dailyQuota || undefined} aria-describedby={smtpErrors.dailyQuota ? "mail-smtp-daily-quota-error" : undefined} value={form.dailyQuota} placeholder={t("manage.mail.smtp.limitPlaceholder")} disabled={disabled} onChange={value => changeSMTP({dailyQuota: value})} />
                    {smtpErrors.dailyQuota && <p id="mail-smtp-daily-quota-error" className="event-manage-validation" role="alert">{smtpErrors.dailyQuota}</p>}
                    {settings.Limits.DailyQuota > 0 && <small data-testid="mail-quota-used">{t("manage.mail.smtp.quotaUsed", {used: settings.Limits.Used24h, limit: settings.Limits.DailyQuota})}</small>}
                </div>
            </div>
            {test && <div className={`event-manage-mail__result${test.Sent ? "" : " is-error"}`} role="status">
                <strong>{t(test.Sent ? "manage.mail.smtp.testOk" : "manage.mail.smtp.testFailed")}</strong>
                {!test.Sent && test.Error ? <MailErrorText {...classifySMTPError(test.Error)} raw={test.Error} />
                    : <span>{test.Sent ? (test.Transport ? t("manage.mail.smtp.testSentVia", {recipient: test.Recipient, transport: mailTransportLabel(test.Transport)}) : t("manage.mail.smtp.testSent", {recipient: test.Recipient})) : t("manage.mail.smtp.testRejected")}</span>}
            </div>}
            {canManage && <div className="event-manage-section__actions event-manage-mail__actions">
                {saveFailure.smtp && <p className="event-manage-validation" role="alert">{saveFailure.smtp}</p>}
                {settings.SMTP && <button className="ib-btn" type="button" disabled={disabled} onClick={() => {setResetError(""); setConfirmReset(true);}}>{t("manage.mail.smtp.usePlatform")}</button>}
                <EventButton className="ib-btn" type="button" disabled={disabled || busy.test || !canTest} onClick={() => void runTest()} busy={busy.test} busyLabel={t("common.busy.checking")}>{t("manage.mail.smtp.test")}</EventButton>
                <EventButton saveDirty={smtpDirty} className="ib-btn ib-btn--primary" type="submit" disabled={disabled || busy.smtp || !smtpDirty || !!smtpValidation} busy={busy.smtp} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton>
            </div>}
        </form>

        <ConfirmDialog open={confirmReset} onCancel={() => setConfirmReset(false)} tone="danger" busy={busy.reset} busyLabel={t("common.busy.restoring")} error={resetError}
            title={t("manage.mail.smtp.resetTitle")} description={t("manage.mail.smtp.resetDescription")}
            confirmLabel={t("manage.mail.smtp.switch")} onConfirm={() => void resetSMTP()}>
            <p className="event-manage-mail__hint">{t("manage.mail.smtp.resetHint")}</p>
        </ConfirmDialog>
    </div>;
}

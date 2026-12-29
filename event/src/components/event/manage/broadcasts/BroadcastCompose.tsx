"use client";

import {toast} from "react-hot-toast";
import Link from "next/link";
import {getEventMailSettings} from "@/api/manageMail";
import { useT } from "@/i18n/useT"
import {useSessionDraftState} from "@/components/event/manage/manualDraft";
import {useRevealFirstError} from "@/components/event/manage/useRevealFirstError";

import {useMemo, useRef, useState, type FocusEvent} from "react";
import {useDraftRouter as useRouter} from "@/components/event/manage/manualDraft";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {BookmarkPlus} from "lucide-react";
import {Wizard, type WizardStep} from "@ui/controls/wizard";
import {apiErrorMessage, ApiErrorCode} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import {countEventBroadcastAudience, sendEventBroadcast, type BroadcastAudience} from "@/api/manageBroadcasts";
import {EventBrandLogo} from "@/components/event/EventBrandLogo";
import {EmptyState} from "@/components/ui/EmptyState";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {t} from "@/i18n/t";
import {useManager} from "../ManagerShell";
import {useDebounced} from "../notifications/useDebounced";
import {AudiencePicker} from "./AudiencePicker";
import {BroadcastMessageFields, BroadcastMessagePreview, ChannelsSection} from "./BroadcastMessageFields";
import {SaveTemplateDialog} from "./SaveTemplateDialog";
import {TemplateStart} from "./TemplateStart";
import {withTemplate, type BroadcastTemplate} from "./broadcastTemplates";
import {
    audienceReady, broadcastPayload, emailBodyFilled, composeValidation, emptyDraft, messageValidation, normalizedAudience, type BroadcastDraft,
} from "./broadcastModel";
import "./broadcasts.css";

const BASE = "/manage/notifications/broadcasts";

function sendErrorMessage(error: unknown): string {
    const code = error instanceof ManageApiError ? error.code : undefined;
    if (code === ApiErrorCode.BroadcastEmptyAudience) return t("manage.broadcasts.error.emptyAudience");
    if (code === ApiErrorCode.BroadcastInvalid) return t("manage.broadcasts.error.invalid");
    return apiErrorMessage(code, t("manage.broadcasts.error.send"));
}

// “Send a message” step by step, as in the platform panel: the channels and what to start from, the message of each
// channel with its preview, who gets it with a live count. Sending asks for confirmation first.
export function BroadcastCompose() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const router = useRouter();
    const queryClient = useQueryClient();
    const [draft, setDraft] = useSessionDraftState<BroadcastDraft>("broadcast-compose", emptyDraft);
    const [confirming, setConfirming] = useState(false);
    // A template chosen over existing content waits here for the replacement to be confirmed.
    const [pendingTemplate, setPendingTemplate] = useState<BroadcastTemplate | null>(null);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState("");
    // Errors show once a field is left empty or after “Submit” is pressed, never on an untouched form.
    const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set());
    const fieldsRef = useRef<HTMLDivElement>(null);
    const revealFirstError = useRevealFirstError(fieldsRef);
    const visible = (field: string) => touched.has(field);
    const leave = (field: string) => (event: FocusEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTouched(current => current.has(field) ? current : new Set(current).add(field));
    };
    const set = (patch: Partial<BroadcastDraft>) => setDraft(current => ({...current, ...patch}));
    const [savingTemplate, setSavingTemplate] = useState(false);

    const currentKey = JSON.stringify(normalizedAudience(draft.Audience));
    const audienceKey = useDebounced(currentKey);
    const audience = useMemo(() => JSON.parse(audienceKey) as BroadcastAudience, [audienceKey]);
    const ready = audienceReady(draft.Audience);
    const count = useQuery({
        queryKey: ["event-broadcast-count", eventID, audienceKey], queryFn: () => countEventBroadcastAudience(eventID, audience),
        enabled: ready && canManage, retry: false, refetchOnWindowFocus: false, placeholderData: previous => previous,
    });
    const settled = audienceKey === currentKey;
    const recipients = ready && settled && !count.isError ? count.data : undefined;
    const validation = composeValidation(draft);
    const canSend = canManage && !validation && recipients !== undefined && recipients > 0 && !count.isFetching;
    const audienceError = !ready ? t(draft.Audience.Kind === "teams" ? "manage.broadcasts.validation.teams" : "manage.broadcasts.validation.participants") : "";

    const written = [draft.Subject, draft.Preheader, draft.InAppTitle, draft.InAppBody, draft.InAppLink].some(text => text.trim() !== "") || emailBodyFilled(draft.Body);
    function applyTemplate(template: BroadcastTemplate) {
        setDraft(current => withTemplate(current, template));
    }
    function pickTemplate(template: BroadcastTemplate) {
        const replaces = (template.kind === "saved" && written) || (template.email && (draft.Subject.trim() !== "" || draft.Preheader.trim() !== "" || emailBodyFilled(draft.Body)))
            || (template.inApp && (draft.InAppTitle.trim() !== "" || draft.InAppBody.trim() !== "" || draft.InAppLink.trim() !== ""));
        if (replaces) setPendingTemplate(template);
        else applyTemplate(template);
    }

    // Leaving a step forward shows what its fields lack and moves to the first of them.
    function checkFields(missing: boolean, ...names: string[]) {
        setTouched(current => new Set([...current, ...names]));
        if (missing) revealFirstError();
        return !missing;
    }
    const checkEmail = () => checkFields(!!messageValidation({...draft, inApp: false}), "subject", "body");
    const checkInApp = () => checkFields(!!messageValidation({...draft, email: false}), "title");

    // The last button: an unfinished channel sends the person back to its step.
    const mail = useQuery({queryKey: ["event-manage-mail", eventID], queryFn: () => getEventMailSettings(eventID), enabled: canManage, retry: false, refetchOnWindowFocus: false});
    async function submit(): Promise<string | void> {
        setError("");
        if (draft.email && !checkEmail()) return "email";
        if (draft.inApp && !checkInApp()) return "in_app";
        if (canSend) setConfirming(true);
    }

    async function send() {
        if (!canSend || sending) return;
        setSending(true);
        setError("");
        try {
            const broadcast = await sendEventBroadcast(eventID, broadcastPayload(draft));
            toast.success(t("manage.broadcasts.sent"));
            await queryClient.invalidateQueries({queryKey: ["event-manage-broadcasts", eventID]});
            setConfirming(false);
            setDraft(current => current === draft ? emptyDraft() : current);
            router.push(`${BASE}/${broadcast.ID}`);
        } catch (failure) {
            setError(sendErrorMessage(failure));
        } finally {setSending(false);}
    }

    if (!canManage) return <div className="event-manage-settings"><EmptyState picture="list" message={t("manage.broadcasts.viewerCannotSend")} /></div>;

    const countText = !ready ? "" : count.isError ? "" : recipients !== undefined && settled ? t("manage.broadcasts.recipients", {count: recipients}) : "";
    const channelStep = (key: "email" | "in_app", part: "email" | "inApp", number: string, check: () => boolean): WizardStep => ({
        key, number, check, title: t(part === "email" ? "manage.broadcasts.channel.email" : "manage.broadcasts.channel.inApp"),
        content: <div className="event-template-grid">
            <div className="event-template-grid__fields" ref={fieldsRef}>
                {part === "email" && noMail && <p className="event-manage-feedback event-manage-feedback--error" role="alert">{t("manage.mail.sender.notConfigured")} <Link className="ib-link" href="/manage/notifications/settings">{t("manage.link.mail")}</Link></p>}
                <BroadcastMessageFields part={part} event={event} value={draft} onChange={set} fields={{visible, leave}} canLoadPresets={canManage} />
            </div>
            <div className="event-template-grid__preview event-broadcast-preview">
                <BroadcastMessagePreview event={event} value={{...draft, email: part === "email", inApp: part === "inApp"}} />
            </div>
        </div>,
    });
    const both = draft.email && draft.inApp;
    // A letter cannot leave an event without any mail server: said on the step of the letter, with the way to set one up.
    const noMail = !!mail.data && !mail.data.PlatformConfigured && !mail.data.SMTP;
    const steps: WizardStep[] = [
        {key: "start", title: t("ui.notif.broadcast.step.start"), check: () => draft.email || draft.inApp, content: <div className="event-template-grid__fields">
            <ChannelsSection value={draft} onChange={set} />
            <TemplateStart event={event} onPick={pickTemplate} />
        </div>},
        ...(draft.email ? [channelStep("email", "email", both ? "2.1" : "2", checkEmail)] : []),
        ...(draft.inApp ? [channelStep("in_app", "inApp", both ? "2.2" : "2", checkInApp)] : []),
        {key: "audience", number: "3", title: t("manage.broadcasts.audience.label"), content: <div className="event-template-grid__fields">
            <section className="event-broadcast-section" role="group" aria-label={t("manage.broadcasts.audience.label")} aria-invalid={!!audienceError || undefined} aria-describedby={audienceError ? "broadcast-audience-error" : undefined}>
                <AudiencePicker event={event} value={draft.Audience} onChange={Audience => set({Audience})} />
                {audienceError && <p id="broadcast-audience-error" className="event-manage-validation" role="alert">{audienceError}</p>}
                <div className="event-broadcast-count" role="status" aria-live="polite">
                    {ready && (count.isFetching || !settled) && <EventBrandLogo event={event} className="event-loading-logo" size={16} />}
                    {countText && <span>{countText}</span>}
                    {ready && count.isError && <span className="event-manage-validation">{t("manage.broadcasts.countError")}</span>}
                </div>
            </section>
            {recipients === 0 && !validation && ready && <p className="event-manage-validation" role="alert">{t("manage.broadcasts.error.emptyAudience")}</p>}
        </div>},
    ];
    return <div className="event-manage-settings">
        <Wizard wide title={t("manage.broadcasts.new")} steps={steps} submitLabel={t("manage.broadcasts.send")} busy={false} busyLabel={t("common.busy.sending")}
            extra={!messageValidation(draft) && <button className="ib-btn" type="button" onClick={() => setSavingTemplate(true)}><BookmarkPlus size={15} aria-hidden="true" /> {t("manage.customTemplates.saveAs.action")}</button>}
            dirty={written || JSON.stringify(draft.Audience) !== JSON.stringify(emptyDraft().Audience)}
            // Closing discards the draft, so the page guard has nothing left to ask about.
            onClose={() => {setDraft(emptyDraft()); router.push(BASE);}} onSubmit={submit} dialogs={<>
            <ConfirmDialog open={pendingTemplate !== null} onCancel={() => setPendingTemplate(null)} title={t("manage.broadcasts.template.replace.title")}
                description={t("manage.broadcasts.template.replace.body", {name: pendingTemplate?.label ?? ""})} confirmLabel={t("manage.broadcasts.template.replace.action")} busyLabel={t("common.busy.applying")}
                onConfirm={() => {if (pendingTemplate) applyTemplate(pendingTemplate); setPendingTemplate(null);}} />
            <ConfirmDialog open={confirming} onCancel={() => setConfirming(false)} title={t("manage.broadcasts.confirm.title", {count: recipients ?? 0})}
                description={t("manage.broadcasts.confirm.body")} confirmLabel={t("manage.broadcasts.confirm.action")} busy={sending} busyLabel={t("common.busy.sending")} error={error || undefined} onConfirm={() => void send()} />
            <SaveTemplateDialog open={savingTemplate} eventID={eventID} message={draft} onClose={() => setSavingTemplate(false)} />
            </>} />
    </div>;
}

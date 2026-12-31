"use client";

import { useT } from "@/i18n/useT"
import {useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useRef, useState, type FormEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import toast from "react-hot-toast";
import {getManageTeamFields} from "@/api/manageTeamFields";
import {useParticipantPreview, participantPreviewForm} from "../ParticipantPreview";
import {ApiErrorCode} from "@/api/apiErrors";
import {createEventTeam, getSelfTeamFields, joinEventTeam} from "@/api/eventTeams";
import type {ParticipantAnswers} from "@/api/participantForm";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {EventBanner} from "@/components/event/EventBanner";
import {EventLoadError} from "@/components/event/EventLoadError";
import {TeamCreateFields} from "./TeamCreateFields";
import {NoTeamScene} from "./NoTeamScene";
import {collectFormAnswers} from "@/components/event/ParticipantFormFields";
import {checkErrors, serverFieldErrors} from "@/components/event/answerErrors";
import {EventButton} from "@/components/ui/EventButton";
import {t} from "@/i18n/t";
import {shortTime} from "./participationStatsModel";
import {forgetJoinCode, parseJoinCode} from "./participationModel";
import {errorText} from "./participationParts";

const MIN_NAME = 3;

// The create-team form checks itself (no browser bubbles in the browser's language): the name, then the
// required team questions. Each message goes under its own field.
export function createTeamErrors(name: string, form: Parameters<typeof collectFormAnswers>[0], fields: ParticipantAnswers): {name?: string; fields: Record<string, string>} {
    const trimmed = name.trim();
    const nameError = !trimmed ? t("participation.noTeam.nameRequired") : trimmed.length < MIN_NAME ? t("participation.noTeam.nameShort", {count: MIN_NAME}) : undefined;
    // A form that may be skipped is still checked in what was filled.
    const fieldErrors = form?.Enabled ? form.Required ? collectFormAnswers(form, fields).errors ?? {} : checkErrors(form.Document.blocks, fields) : {};
    return {name: nameError, fields: fieldErrors};
}

// No team yet: one form with a switch, to create a team or to join one with a link or a code.
// The demonstration joins by a code already in its field, so that both ways can be shown.
const DEMO_JOIN_CODE = "demo-team-2026";

export function NoTeam({event, rosterOpen, closedReason, linkCode, preview, createReason = "", joinReason = "", min, max, until}: {event: PublicEventInfo; rosterOpen: boolean; closedReason: string; linkCode: string; preview: boolean; createReason?: string; joinReason?: string;
    // The size a team must have and the moment it must be gathered by, where the server tells them.
    min?: number | null; max?: number | null; until?: string | null}) {
    const t = useT()
    const queryClient = useQueryClient();
    const simulation = useParticipantPreview(event.EventID);
    const [code, setCode] = useSessionDraftState("team-join-code", simulation.active ? DEMO_JOIN_CODE : linkCode);
    const [name, setName] = useSessionDraftState("create-team-name", "");
    const [fields, setFields] = useSessionDraftState<ParticipantAnswers>("create-team-fields", {});
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [fieldError, setFieldError] = useState<{field: "name" | "code"; message: string} | null>(null);
    const [teamFieldErrors, setTeamFieldErrors] = useState<Record<string, string>>({});
    const createForm = useRef<HTMLFormElement>(null);
    // One form at a time: creating comes first, a link with a code opens joining.
    const [picked, setPicked] = useState<"create" | "join" | null>(null);
    const mode = picked ?? (linkCode ? "join" : "create");
    const fieldsQuery = useQuery({queryKey: [simulation.active ? "event-management-team-fields" : "event-team-fields", event.EventID], queryFn: () => simulation.active ? getManageTeamFields(event.EventID) : getSelfTeamFields(), select: simulation.active ? participantPreviewForm : undefined, enabled: rosterOpen && !createReason && (!preview || simulation.active), refetchOnWindowFocus: false});
    const refresh = () => Promise.all([
        queryClient.invalidateQueries({queryKey: ["event-own-team", event.EventID]}),
        queryClient.invalidateQueries({queryKey: ["event-participant-info", event.EventID]}),
        queryClient.invalidateQueries({queryKey: ["event-participation", event.EventID]}),
    ]);
    // Nothing to join or create: the page says so as a state, not as a line over an empty page.
    if (!rosterOpen) return <NoTeamScene note={closedReason || t("participation.noTeam.frozen")} />;
    const facts = [min && max ? t("participation.my.teamSize", {min, max}) : "", until ? t("participation.my.gatherBy", {date: shortTime(until)}) : ""].filter(Boolean).join(" ");
    const join = async (submit: FormEvent) => {
        submit.preventDefault();
        if (simulation.active) { simulation.update({team: {ID: crypto.randomUUID(), Name: t("participantPreview.joinedTeam"), Role: 1, MemberCount: Math.max(2, simulation.config?.MinTeamSize ?? 0), MinTeamSize: simulation.config?.MinTeamSize, MaxTeamSize: simulation.config?.MaxTeamSize, CaptainID: crypto.randomUUID(), JoinCode: "", JoinCodeExpiresAt: null, ExtraFields: {}, Admitted: true, Formed: false}}); return; }
        if (preview) { toast(t("participation.preview.noChanges")); return; }
        setBusy(true);
        setError("");
        setFieldError(null);
        try {
            await joinEventTeam(event.EventID, parseJoinCode(code));
            setCode(linkCode);
            forgetJoinCode();
            await refresh();
        } catch (failure) {
            // JoinTeam: 404 = unknown link; 409 = full team, expired link or closed roster.
            const code = failure && typeof failure === "object" && "code" in failure ? failure.code : undefined;
            // A full team is a dead end without the next step.
            const message = code === ApiErrorCode.TeamFull ? t("participation.noTeam.full") : errorText(failure, t("participation.noTeam.joinFailed"));
            if (code === ApiErrorCode.TeamNotFound || code === ApiErrorCode.TeamInvitationUnavailable || code === ApiErrorCode.InvitationExpired) setFieldError({field: "code", message});
            else setError(message);
            // The team filled up or the rosters closed meanwhile: the page shows what is left to do.
            void refresh();
        } finally { setBusy(false); }
    };
    const create = async (submit: FormEvent) => {
        submit.preventDefault();
        const invalid = createTeamErrors(name, fieldsQuery.data, fields);
        setFieldError(invalid.name ? {field: "name", message: invalid.name} : null);
        setTeamFieldErrors(invalid.fields);
        if (invalid.name || Object.keys(invalid.fields).length) {
            requestAnimationFrame(() => {
                const first = createForm.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
                (first?.matches("input,textarea,select,button") ? first : first?.querySelector<HTMLElement>("input,textarea,select,button") ?? first)?.focus();
            });
            return;
        }
        if (simulation.active) { simulation.update({team: {ID: crypto.randomUUID(), Name: name.trim(), Role: 0, CaptainID: simulation.state!.userID, MemberCount: Math.max(1, simulation.config?.MinTeamSize ?? 0), MinTeamSize: simulation.config?.MinTeamSize, MaxTeamSize: simulation.config?.MaxTeamSize, JoinCode: `preview-${crypto.randomUUID()}`, JoinCodeExpiresAt: null, ExtraFields: fields, Admitted: true, Formed: false}}); setName(""); setFields({}); return; }
        if (preview) { toast(t("participation.preview.noChanges")); return; }
        setBusy(true);
        setError("");
        setFieldError(null);
        try {
            await createEventTeam(event.EventID, name.trim(), fields);
            setName(""); setFields({});
            await refresh();
        } catch (failure) {
            const code = failure && typeof failure === "object" && "code" in failure ? failure.code : undefined;
            const message = errorText(failure, t("participation.noTeam.createFailed"));
            const refused = serverFieldErrors(fieldsQuery.data?.Document.blocks, fields, failure);
            if (refused) setTeamFieldErrors(refused);
            else if (code === ApiErrorCode.TeamNameInvalid || code === ApiErrorCode.TeamExists || code === ApiErrorCode.NameInvalidCharacters) setFieldError({field: "name", message});
            else setError(message);
            // The team filled up or the rosters closed meanwhile: the page shows what is left to do.
            void refresh();
        } finally { setBusy(false); }
    };
    return <>
        {linkCode && <div className="event-participation__banners ib-banner-stack"><EventBanner tone="info" title={t("participation.noTeam.linkTitle")} /></div>}
        <NoTeamScene title={t("participation.noTeam.invite")} note={t("participation.noTeam.note").replace(/([^.])$/, "$1.")} facts={facts} form={fieldsQuery.data?.Enabled ? "long" : "short"}>
        <section className="event-pp-card event-pp-one" aria-label={t("participation.noTeam.ways")}>
            <header className="event-pp-card__head">
                <div className="ib-seg ib-seg--block event-pp-one__switch" role="group" aria-label={t("participation.noTeam.ways")}>{(["create", "join"] as const).map(way =>
                    <button key={way} type="button" aria-pressed={mode === way} onClick={() => {setPicked(way); setError(""); setFieldError(null);}}>{t(way === "create" ? "participation.noTeam.create" : "participation.noTeam.join")}</button>)}
                </div>
            </header>
            <div className="event-pp-card__body">{mode === "join" ?
                <form method="post" className="event-part__form" noValidate onSubmit={event => void join(event)}>
                    <label className="ib-field"><span className="ib-field__label">{t("participation.noTeam.code")}</span><input className="ib-input ib-input--mono" type="text" aria-invalid={fieldError?.field === "code" || undefined} aria-describedby={fieldError?.field === "code" ? "team-join-code-error" : undefined} value={code} onChange={event => {setCode(event.target.value); setFieldError(null);}} autoComplete="off" disabled={busy} />{fieldError?.field === "code" && <span className="ib-field__error" id="team-join-code-error" role="alert">{fieldError.message}</span>}</label>
                    <button type="submit" className="ib-btn ib-btn--primary" disabled={busy || !!joinReason || !parseJoinCode(code)}>{t("participation.noTeam.join")}</button>
                    {joinReason && <p className="event-part__note">{joinReason}</p>}
                </form>
                : createReason ? <p className="event-part__note">{createReason}</p> : <form method="post" ref={createForm} className="event-part__form" noValidate onSubmit={event => void create(event)}>
                    <TeamCreateFields name={name} onName={value => {setName(value); setFieldError(null);}} nameError={fieldError?.field === "name" ? fieldError.message : undefined} form={fieldsQuery.data} answers={fields} errors={teamFieldErrors} onAnswer={(key, value) => {setFields(current => ({...current, [key]: value})); setTeamFieldErrors(current => { const next = {...current}; delete next[key]; return next; });}} disabled={busy} />
                    {fieldsQuery.isError && <EventLoadError compact message={t("participation.noTeam.fieldsFailed")} error={fieldsQuery.error} onRetry={() => void fieldsQuery.refetch()} />}
                    <EventButton type="submit" className="ib-btn ib-btn--primary" disabled={busy || (fieldsQuery.isPending && (!preview || simulation.active))} busy={busy} busyLabel={t("common.busy.creating")}>{t("participation.noTeam.createAction")}</EventButton>
                </form>
            }</div>
        </section>
        {error && <p className="ib-cmodal__msg is-error" role="alert">{error}</p>}
        </NoTeamScene>
    </>;
}

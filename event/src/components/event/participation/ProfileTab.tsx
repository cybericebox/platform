"use client";

import { useT } from "@/i18n/useT"
import {tPlural} from "@/i18n/t";
import {useParticipantPreview} from "../ParticipantPreview";
import {eventStarted} from "@/components/event/useLiveSchedule";
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useLayoutEffect, useRef, useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import toast from "react-hot-toast";
import {toastFailure} from "@/components/ui/toastApiError";
import {ApiErrorCode} from "@/api/apiErrors";
import {Lock, Pencil, Trash2} from "lucide-react";
import {IconAction} from "./IconAction";
import {IdHead, type Fact} from "./IdHead";
import {BeforeStart, type Todo} from "./BeforeStart";
import {FairPlayReports} from "@/components/event/fairplay/FairPlayReports";
import {getOwnParticipantAnswers, putOwnParticipantAnswers, putSelfPseudonym, type ParticipantAnswers} from "@/api/participantForm";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import type {OwnTeam} from "@/api/clientAuth";
import {TeamRole} from "@/api/eventTeams";
import Link from "next/link";
import type {ParticipantEventInfo} from "@/types/participantEventInfo";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {EventButton} from "@/components/ui/EventButton";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {eventRoleLabel} from "@/utils/roles";
import {AnswersCard} from "./AnswersCard";
import {Card, SolvesTable, formatNumber, type BlockState} from "./participationBlocks";
import {changedEditableAnswers} from "./participationModel";
import {errorText} from "./participationParts";
import {useParticipation} from "./participationRules";
import {useOwnProgress, withDone} from "./useOwnProgress";
import {NoTeamScene} from "./NoTeamScene";
import {ownSolves, successRate} from "./participationStatsModel";
import {useParticipationStats} from "./useParticipationStats";

function PseudonymEditor({info, eventID}: {info: ParticipantEventInfo; eventID: string}) {
    const t = useT()
    const queryClient = useQueryClient();
    const [editing, setEditing] = useSessionDraftState("profile-editing", false, {dirty: () => false});
    const [valueEdit, setValue] = useSessionDraftState<string | null>("profile-pseudonym", null);
    const value = valueEdit ?? info.Pseudonym ?? "";
    const [busy, setBusy] = useState(false);
    const [fieldError, setFieldError] = useState("");
    const latestValue = useRef(value);
    useLayoutEffect(() => {latestValue.current = value;}, [value]);
    const dirty = (value.trim() || null) !== (info.Pseudonym?.trim() || null);
    useDraftDirty("profile-pseudonym", dirty);
    const save = async (next: string | null) => {
        if (busy || next === (info.Pseudonym?.trim() || null)) return;
        const submitted = value;
        setBusy(true);
        setFieldError("");
        try {
            await putSelfPseudonym(next);
            await queryClient.invalidateQueries({queryKey: ["event-participant-info", eventID]});
            if (latestValue.current === submitted) {setValue(null); setEditing(false);}
            toast.success(next ? t("participation.pseudonym.saved") : t("participation.pseudonym.removed"));
        } catch (error) {
            const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
            const message = errorText(error, t("participation.pseudonym.saveFailed"));
            if (editing && (code === ApiErrorCode.PseudonymInvalid || code === ApiErrorCode.PseudonymTaken || code === ApiErrorCode.NameInvalidCharacters)) setFieldError(message);
            else toastFailure(error, message);
        } finally { setBusy(false); }
    };
    if (editing) return <><dt>{t("participation.pseudonym.label")}</dt><dd><form method="post" className="event-pp-rename" onSubmit={event => { event.preventDefault(); void save(value.trim() || null); }}>
        <div className="ib-field"><input className="ib-input" aria-invalid={!!fieldError || undefined} aria-describedby={fieldError ? "participant-pseudonym-error" : undefined} value={value} onChange={event => {setFieldError(""); setValue((event.target.value.trim() || null) === (info.Pseudonym?.trim() || null) ? null : event.target.value);}} maxLength={32} minLength={2} aria-label={t("participation.pseudonym.label")} autoFocus />{fieldError && <p className="ib-field__error" id="participant-pseudonym-error" role="alert">{fieldError}</p>}</div>
        <EventButton saveDirty={dirty} type="submit" className="ib-btn ib-btn--primary ib-btn--sm" busy={busy} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton>
        <button type="button" className="ib-btn ib-btn--sm" disabled={busy} onClick={() => setEditing(false)}>{t("common.cancel")}</button>
    </form></dd></>;
    return <>
        <dt>{t("participation.pseudonym.label")}</dt>
        <dd><span>{info.Pseudonym || t("participation.pseudonym.notSet")}</span>
            {info.PseudonymEditable
                ? <span className="event-pp-actions">
                    <IconAction label={t(info.Pseudonym ? "participation.my.changePseudonym" : "participation.my.addPseudonym")} icon={<Pencil size={18} aria-hidden="true" />} onClick={() => setEditing(true)} />
                    {info.Pseudonym && <IconAction danger disabled={busy} label={t("participation.my.removePseudonym")} icon={<Trash2 size={18} aria-hidden="true" />} onClick={() => void save(null)} />}
                </span>
                : <EventTooltip content={t("participation.pseudonym.locked")}>{id => <span className="event-pp-field__lock" tabIndex={0} aria-describedby={id} aria-label={t("participation.pseudonym.locked")}><Lock aria-hidden="true" /></span>}</EventTooltip>}
        </dd>
    </>;
}

// The participant's own page: who they are, how they do and what they answered.
export function ProfileTab({event, info, team, finished, preview, now, onOpenTeam}: {
    event: PublicEventInfo; info: ParticipantEventInfo | null; team: OwnTeam | null; finished: boolean; preview: boolean; now: number; onOpenTeam: () => void;
}) {
    const t = useT()
    const simulation = useParticipantPreview(event.EventID);
    const queryClient = useQueryClient();
    // The organizers' preview reads the real moderators team, so it is always a team.
    const teamMode = event.Participation === 1 || preview && !simulation.active;
    // In a team event the statistics are the team's: without a team the server has none (and answers an error).
    const noTeam = event.Participation === 1 && !team && !preview;
    // Before the start nobody has points or solves: the page says nothing of them.
    const started = eventStarted(event) || Date.parse(event.StartTime) <= now;
    const stats = useParticipationStats(event.EventID, {preview, enabled: !noTeam});
    const participation = useParticipation(event.EventID, noTeam);
    const progress = useOwnProgress(event.EventID, started && !noTeam && (simulation.active || !preview));
    // An organiser playing in the organisers' team has no registration: no questionnaire and no name to change.
    const organisers = !!info?.Staff;
    const answers = useQuery({queryKey: ["event-own-answers", event.EventID], queryFn: () => getOwnParticipantAnswers(), enabled: !preview && !organisers && !simulation.active, retry: false, refetchOnWindowFocus: false});
    const data = stats.stats;
    const me = data?.Me;
    // In a team the participant's own line is their share of the solves; alone it is the whole result, hints paid from the balance included.
    const listed = data ? withDone(data.Team.Solves, progress?.done ?? []) : [];
    // A task done without a flag is known by the name of whoever answered it.
    const mine = data ? (teamMode ? [...ownSolves(listed, data.Me.UserID), ...listed.filter(item => !item.SolvedByUserID && !!data.Me.Name && item.SolvedByName === data.Me.Name)] : listed) : [];
    const points = data ? (teamMode ? data.Me.Points : data.Points) : 0;
    const scopeState: BlockState = !data ? (stats.state as BlockState) : mine.length === 0 ? "empty" : "ready";
    const save = async (draft: ParticipantAnswers) => {
        if (preview) { toast(t("participation.preview.noChanges")); return; }
        if (!answers.data) return;
        try {
            const changed = changedEditableAnswers(answers.data.Form, answers.data.Answers, draft, answers.data.Missing ?? []);
            if (Object.keys(changed).length) queryClient.setQueryData(["event-own-answers", event.EventID], await putOwnParticipantAnswers(event.EventID, changed));
            await queryClient.invalidateQueries({queryKey: ["event-participant-info", event.EventID]});
            toast.success(t("participation.fields.saved"));
        } catch (error) {
            throw new Error(errorText(error, t("participation.fields.saveFailed")), {cause: error});
        }
    };
    const allowPseudonym = !teamMode && !!info?.AllowPseudonyms;
    const name = info?.DisplayName || info?.RealName || me?.Name || "—";
    // What one did oneself: the points, how often an answer was right, the tasks solved first.
    const rate = me ? successRate(me.CorrectAttempts, me.Attempts) : null;
    const facts: Fact[] = data && started && !noTeam ? [
        ...(progress?.points !== false ? [["points", formatNumber(points), tPlural("participation.my.points", points)] as Fact] : []),
        ...(!teamMode && (simulation.active || !preview) && progress && progress.total > 0 ? [["solved", t("participation.stats.outOf", {solved: progress.solved, total: progress.total}), t("participation.my.solved")] as Fact] : []),
        ...(rate !== null ? [["rate", `${rate}%`, t("participation.my.rate")] as Fact] : []),
        ...(me && me.FirstBloods > 0 ? [["first", formatNumber(me.FirstBloods), tPlural("participation.my.firstBloods", me.FirstBloods)] as Fact] : []),
    ] : [];
    // A person alone has no team to name, though the server keeps one of one.
    const role = !teamMode ? null : preview && !simulation.active ? me && (me.Role === 0 ? eventRoleLabel(0) : t("participation.team.member")) : team?.Role === TeamRole.Captain ? t("participation.team.captainMark") : null;
    const form = answers.data?.Form.Enabled ? answers.data : undefined;
    const todos: Todo[] = !teamMode && form ? [{key: "data", title: t("participation.my.data"), done: !form.Missing?.length,
        note: form.Missing?.length ? t("participation.form.missingNote") : t("participation.my.filled"), action: t("participation.my.fill"),
        run: () => document.querySelector<HTMLButtonElement>("#my-data .event-pp-card__actions button")?.click()}] : [];
    const nameRows = <dl className="event-pp-answers">
        <dt>{t("participation.my.nameInResults")}</dt>
        <dd>{name}{allowPseudonym && info?.RealName && info.DisplayName && info.DisplayName !== info.RealName && <span className="event-pp-head__note">{t("participation.self.realName", {name: info.RealName})}</span>}</dd>
        {allowPseudonym && info && !preview && <PseudonymEditor info={info} eventID={event.EventID} />}
    </dl>;
    const sub = teamMode && (team || role) ? <>{team && <Link href="/team">{team.Name}</Link>}{role && <span>{role}</span>}</> : teamMode ? undefined : t("participation.my.solo");
    return <div className="event-pp is-board">
        <IdHead label={t("participation.self.title")} name={<h2 className="event-pp-head__name">{name}</h2>} sub={sub} facts={facts} startsAt={started ? undefined : event.StartTime} now={now} finished={finished} />
        {/* After the start only the organisers put a person into a team: no way to the team page is offered then. */}
        {noTeam && (participation.data?.RosterReason === "roster_frozen_at_start"
            ? <NoTeamScene note={t("participation.noTeam.frozenAtStart")} />
            : <NoTeamScene note={t("participation.stats.noTeam")}><button type="button" className="ib-btn" onClick={onOpenTeam}>{t("participation.stats.toTeam")}</button></NoTeamScene>)}
        {/* The columns come whole: filled one by one, they moved each other. */}
        {!noTeam && started && scopeState === "loading" || !organisers && !preview && !simulation.active && answers.isLoading ? <EventLoading event={event} page label={t(scopeState === "loading" ? "participation.solves.loading" : "participation.loading")} /> : <div className="event-pp-cols">
            <div className="event-pp-column">
                {!started && !teamMode && <BeforeStart todos={todos} blocking={progress?.blocking} />}
                {/* Nothing solved yet: no empty table. */}
                {!noTeam && started && scopeState !== "empty" && <SolvesTable event={event} state={scopeState} solves={mine} now={now} showSolver={false} error={stats.error} onRetry={stats.retry} title={t("participation.my.mySolves")} />}
            </div>
            <div className="event-pp-column">
                {organisers ? null : answers.isPending && !preview && !simulation.active ? <Card title={t("participation.my.data")}><EventLoading event={event} label={t("participation.loading")} /></Card>
                    : answers.isError ? <Card title={t("participation.my.data")}><EventLoadError message={t("participation.fields.loadFailed")} error={answers.error} onRetry={() => void answers.refetch()} /></Card>
                        : <div id="my-data"><AnswersCard scope="participant" title={t("participation.my.data")} editLabel={t("participation.my.editData")} lead={nameRows} form={form?.Form} erased={form?.ErasedAnswers} answers={form?.Answers ?? {}}
                            missing={form?.Missing ?? []} canEdit={!!form?.Editable && !finished} whyReadOnly={!form || finished ? undefined : t("participation.form.readOnly")} onSave={save} /></div>}
                {/* The team's reports with their answers. */}
                {(simulation.active || !preview) && !organisers && !!team && <FairPlayReports eventID={event.EventID} canAppeal={team.CanAppeal} />}
            </div>
        </div>}
    </div>;
}

"use client";

import { useT } from "@/i18n/useT"
import {useParticipantPreview} from "../ParticipantPreview";
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useLayoutEffect, useRef, useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import toast from "react-hot-toast";
import {toastFailure} from "@/components/ui/toastApiError";
import {ApiErrorCode} from "@/api/apiErrors";
import {Lock} from "lucide-react";
import {getOwnParticipantAnswers, putOwnParticipantAnswers, putSelfPseudonym, type ParticipantAnswers} from "@/api/participantForm";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import type {OwnTeam} from "@/api/clientAuth";
import type {ParticipantEventInfo} from "@/types/participantEventInfo";
import {EventBanner} from "@/components/event/EventBanner";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {VpnConnectionStatus, useEventVpn} from "@/components/event/vpn/EventVpn";
import {EventButton} from "@/components/ui/EventButton";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {eventRoleLabel} from "@/utils/roles";
import {AnswersCard} from "./AnswersCard";
import {CategoryChartCard, Card, PointsChartCard, SolvesTable, StatTiles, statTiles, formatNumber, type BlockState} from "./participationBlocks";
import {changedEditableAnswers} from "./participationModel";
import {errorText} from "./participationParts";
import {chartWindow, cumulativePoints, ownSolves, placeText, shortTime, solveEntries, timelineEntries} from "./participationStatsModel";
import {useEventAccent} from "./useEventAccent";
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
    if (editing) return <form className="event-pp-rename" onSubmit={event => { event.preventDefault(); void save(value.trim() || null); }}>
        <div className="ib-field"><input className="ib-input" aria-invalid={!!fieldError || undefined} aria-describedby={fieldError ? "participant-pseudonym-error" : undefined} value={value} onChange={event => {setFieldError(""); setValue((event.target.value.trim() || null) === (info.Pseudonym?.trim() || null) ? null : event.target.value);}} maxLength={32} minLength={2} aria-label={t("participation.pseudonym.label")} autoFocus />{fieldError && <p className="ib-field__error" id="participant-pseudonym-error" role="alert">{fieldError}</p>}</div>
        <EventButton saveDirty={dirty} type="submit" className="ib-btn ib-btn--primary ib-btn--sm" busy={busy} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton>
        <button type="button" className="ib-btn ib-btn--sm" disabled={busy} onClick={() => setEditing(false)}>{t("common.cancel")}</button>
    </form>;
    return <div className="event-pp-rename">
        <span className="event-pp-hero__sub">{t("participation.pseudonym.line", {value: info.Pseudonym || t("participation.pseudonym.notSet")})}</span>
        {info.PseudonymEditable
            ? <><button type="button" className="ib-btn ib-btn--sm" onClick={() => { setEditing(true); }}>{info.Pseudonym ? t("participation.pseudonym.change") : t("common.add")}</button>
                {info.Pseudonym && <button type="button" className="ib-btn ib-btn--sm ib-btn--ghost" disabled={busy} onClick={() => void save(null)}>{t("participation.pseudonym.remove")}</button>}</>
            : <EventTooltip content={t("participation.pseudonym.locked")}>{id => <span className="event-pp-field__lock" tabIndex={0} aria-describedby={id} aria-label={t("participation.pseudonym.locked")}><Lock aria-hidden="true" /></span>}</EventTooltip>}
    </div>;
}

function VpnCard() {
    const t = useT()
    const vpn = useEventVpn();
    if (!vpn.available) return null;
    return <Card title={t("participation.vpn.title")}>
        <VpnConnectionStatus ready={vpn.ready} connected={vpn.connected} />
        <div className="event-part__actions"><button type="button" className="ib-btn ib-btn--primary" onClick={vpn.openVpn}>{t("participation.vpn.setup")}</button></div>
    </Card>;
}

// The participant's own page: who they are, how they do and what they answered.
export function ProfileTab({event, info, team, finished, preview, now, onOpenTeam}: {
    event: PublicEventInfo; info: ParticipantEventInfo | null; team: OwnTeam | null; finished: boolean; preview: boolean; now: number; onOpenTeam: () => void;
}) {
    const t = useT()
    const simulation = useParticipantPreview(event.EventID);
    const queryClient = useQueryClient();
    const accent = useEventAccent();
    // The organizers' preview reads the real moderators team, so it is always a team.
    const teamMode = event.Participation === 1 || preview && !simulation.active;
    // In a team event the statistics are the team's: without a team the server has none (and answers an error).
    const noTeam = event.Participation === 1 && !team && !preview;
    const stats = useParticipationStats(event.EventID, {preview, enabled: !noTeam});
    const answers = useQuery({queryKey: ["event-own-answers", event.EventID], queryFn: () => getOwnParticipantAnswers(), enabled: !preview, retry: false, refetchOnWindowFocus: false});
    const data = stats.stats;
    const me = data?.Me;
    // In a team the participant's own line is their share of the solves; alone it is the whole result, hints paid from the balance included.
    const mine = data ? (teamMode ? ownSolves(data.Team.Solves, data.Me.UserID) : data.Team.Solves) : [];
    const points = data ? (teamMode ? data.Me.Points : data.Points) : 0;
    const series = data ? (teamMode ? cumulativePoints(solveEntries(mine)) : cumulativePoints(timelineEntries(data.Timeline))) : [];
    const lastAt = series.length ? series[series.length - 1][0] : null;
    const window = chartWindow(event.StartTime, event.FinishTime, now, lastAt);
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
    const tiles = statTiles({
        solves: data ? (teamMode ? data.Me.Solves : data.Solved) : 0, firstBloods: me?.FirstBloods ?? 0, hints: me?.Hints ?? 0,
        // Hints are a choice of each task now: the tile shows once one was opened.
        hintsEnabled: (me?.Hints ?? 0) > 0,
        attempts: me?.Attempts ?? 0, correct: me?.CorrectAttempts ?? 0, scope: "me",
    });
    const shownTiles = tiles.map(tile => data ? tile : {...tile, value: "—", note: undefined});
    const admitted = team?.Admitted !== false;
    const allowPseudonym = !teamMode && !!info?.AllowPseudonyms;
    const name = info?.DisplayName || info?.RealName || me?.Name || "—";
    return <div className="event-pp">
        {preview && !simulation.active && <div className="event-participation__banners ib-banner-stack"><EventBanner tone="info" title={t("participation.preview.title")} message={t("participation.preview.message")} /></div>}
        <section className="event-pp-card event-pp-hero" aria-label={t("participation.self.title")}>
            <div className="event-pp-hero__who">
                <h2 className="event-pp-hero__name">{name}</h2>
                {allowPseudonym && info?.RealName && info.DisplayName && info.DisplayName !== info.RealName && <span className="event-pp-hero__sub">{t("participation.self.realName", {name: info.RealName})}</span>}
                <div className="event-pp-hero__tags">
                    {preview && !simulation.active
                        ? me && <span className="ib-tag ib-tag--role">{me.Role === 0 ? eventRoleLabel(0) : t("participation.team.member")}</span>
                        : <span className="ib-tag ib-tag--ok">{me?.JoinedAt ? t("participation.self.confirmedAt", {date: shortTime(me.JoinedAt)}) : t("participation.self.confirmed")}</span>}
                    {teamMode && !admitted && <span className="ib-tag ib-tag--warn">{t("participation.team.incomplete")}</span>}
                </div>
                {allowPseudonym && info && !preview && <PseudonymEditor info={info} eventID={event.EventID} />}
            </div>
            {!noTeam && <dl className="event-pp-hero__score">
                {!preview && <div><dt>{teamMode ? t("participation.stats.teamPlace") : t("participation.stats.myPlace")}</dt><dd>{data ? placeText(data.Rank) : "—"}</dd></div>}
                <div><dt>{teamMode ? t("participation.stats.myPoints") : t("participation.stats.points")}</dt><dd>{data ? formatNumber(points) : "—"}</dd></div>
            </dl>}
        </section>
        {noTeam ? <Card title={t("participation.stats.title")}>
            <EmptyState picture="columns" message={t("participation.stats.noTeam")} action={<button type="button" className="ib-btn ib-btn--primary" onClick={onOpenTeam}>{t("participation.stats.toTeam")}</button>} />
        </Card> : <>
            <StatTiles label={t("participation.stats.title")} tiles={shownTiles} />
            <div className="event-pp-charts">
                {/* Partly credited answers are points without a solve: the chart has them while the lists stay empty. */}
                <PointsChartCard event={event} title={t("participation.chart.points.title")} state={series.length ? "ready" : scopeState} error={stats.error} onRetry={stats.retry} window={window}
                    series={[{name: t("participation.chart.points.mine"), points: series, color: accent}]} />
                <CategoryChartCard event={event} state={scopeState} solves={mine} color={accent} error={stats.error} onRetry={stats.retry} />
            </div>
            <SolvesTable event={event} state={scopeState} solves={mine} now={now} showSolver={false} error={stats.error} onRetry={stats.retry} title={t("participation.solves.title")} />
        </>}
        {preview && !simulation.active && <Card title={t("participation.form.cardTitle")}><EmptyState message={t("participation.preview.noForm")} picture="list" /></Card>}
        {answers.isPending && !preview && <Card title={t("participation.form.cardTitle")}><EventLoading event={event} label={t("participation.loading")} /></Card>}
        {answers.isError && <Card title={t("participation.form.cardTitle")}><EventLoadError message={t("participation.fields.loadFailed")} error={answers.error} onRetry={() => void answers.refetch()} /></Card>}
        {answers.data && answers.data.Form.Enabled && <AnswersCard scope="participant" title={t("participation.form.cardTitle")} form={answers.data.Form} erased={answers.data.ErasedAnswers} answers={answers.data.Answers}
            missing={answers.data.Missing ?? []} canEdit={answers.data.Editable && !finished} whyReadOnly={finished ? t("participation.form.finished") : t("participation.form.readOnly")} onSave={save} />}
        {!preview && <VpnCard />}
    </div>;
}

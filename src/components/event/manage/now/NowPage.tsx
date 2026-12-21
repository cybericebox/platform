"use client";

import {useEffect, useState} from "react";
import {Check, Clock, TriangleAlert} from "lucide-react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {cancelRunStart, getRunState, startRun, type RunIssue, type RunState} from "@/api/manageRun";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventButton} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";
import {t} from "@/i18n/t";
import {ExtendDialog} from "./ExtendDialog";
import {clockText, effectivePhase, hhmm, secondsUntil} from "./nowModel";

const ISSUE_KINDS = ["stands", "tasks", "people", "mail"];
const runKey = (eventID: string) => ["event-management-run", eventID];

function Issue({issue}: {issue: RunIssue}) {
    const known = ISSUE_KINDS.includes(issue.Kind);
    return <div className="event-now__issue">
        <TriangleAlert className="ib-icon" aria-hidden="true" />
        <div><b>{t(known ? `manage.now.issue.${issue.Kind}` : "manage.now.issue.other", {count: issue.Count})}</b>{issue.Items.length > 0 && <small>{issue.Items.join(", ")}</small>}</div>
    </div>;
}

// «Зараз»: before the start, the countdown, and the running event. One place for the button, the end and what is not ready.
export function NowPage() {
    const {event, canManage} = useManager();
    const queryClient = useQueryClient();
    const eventID = event.EventID;
    const state = useQuery({
        queryKey: runKey(eventID), queryFn: () => getRunState(eventID), retry: false, refetchOnWindowFocus: true,
        // A countdown is followed every second; the rest of the time every few seconds.
        refetchInterval: query => query.state.data?.Phase === "countdown" ? 1000 : 5000,
    });
    const [now, setNow] = useState(() => Date.now());
    const [starting, setStarting] = useState(false);
    const [stopping, setStopping] = useState(false);
    const [extending, setExtending] = useState(false);
    const phaseNow = state.data ? effectivePhase(state.data, now + (Date.parse(state.data.ServerNow) - state.dataUpdatedAt)) : null;
    const ticking = phaseNow === "countdown" || phaseNow === "running";
    useEffect(() => {
        if (!ticking) return;
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [ticking]);
    // The countdown reached zero on this clock: ask the server at once instead of waiting for the next poll.
    const refetch = state.refetch;
    const flipped = state.data?.Phase === "countdown" && phaseNow === "running";
    useEffect(() => { if (flipped) void refetch(); }, [flipped, refetch]);

    if (state.isError && !state.data) return <EventLoadError message={t("manage.now.loadFailed")} error={state.error} onRetry={() => void state.refetch()} />;
    if (!state.data || !phaseNow) return <EventLoading event={event} />;
    const run: RunState = state.data;
    const serverNow = now + (Date.parse(run.ServerNow) - state.dataUpdatedAt);
    const issues = run.Readiness.Issues.filter(issue => issue.Count > 0);

    async function press() {
        if (starting) return;
        setStarting(true);
        try {
            const started = await startRun(eventID, run.Part ? {PartID: run.Part.ID} : {});
            queryClient.setQueryData<RunState>(runKey(eventID), current => current && {...current, Phase: "countdown", StartsAt: started.StartedAt, ServerNow: started.ServerNow});
            void queryClient.invalidateQueries({queryKey: runKey(eventID)});
        } catch (failure) { toastFailure(failure, t("manage.now.startFailed")); }
        finally { setStarting(false); }
    }
    async function stop() {
        if (stopping) return;
        setStopping(true);
        try {
            await cancelRunStart(eventID);
            await queryClient.invalidateQueries({queryKey: runKey(eventID)});
        } catch (failure) { toastFailure(failure, t("manage.now.stopFailed")); }
        finally { setStopping(false); }
    }

    const status = phaseNow === "before"
        ? (issues.length ? <span className="event-manage-status"><TriangleAlert size={16} aria-hidden="true" />{t("manage.now.status.issues", {count: issues.length})}</span> : <span className="event-manage-status"><Check size={16} aria-hidden="true" />{t("manage.now.status.ready")}</span>)
        : <span className="event-manage-status"><Clock size={16} aria-hidden="true" />{t(`manage.now.status.${phaseNow}`)}</span>;
    const subtitle = phaseNow === "before" ? t(run.StartMode === "button" ? "manage.now.subtitle.button" : "manage.now.subtitle.schedule")
        : phaseNow === "running" && run.StartsAt ? t("manage.now.subtitle.started", {time: hhmm(run.StartsAt)}) : "";

    return <div className="event-manage-settings event-now">
        <header className="event-manage-heading"><div><h1>{t("manage.now.title")}</h1>{subtitle && <p>{subtitle}</p>}</div>{status}</header>
        {phaseNow === "before" && <div className="event-now__grid">
            <div className="event-now__col">
                <section className="event-manage-section"><div className="event-manage-section__head"><h2>{t("manage.now.notReady")}</h2></div>
                    {issues.length ? issues.map(issue => <Issue key={issue.Kind} issue={issue} />) : <p className="event-now__ok"><Check className="ib-icon" aria-hidden="true" />{t("manage.now.allReady")}</p>}
                </section>
                {run.Opens.length > 0 && <section className="event-manage-section"><div className="event-manage-section__head"><h2>{t("manage.now.opens")}</h2></div>
                    <ul className="event-now__opens">{run.Opens.map(item => <li key={item.Name}><span><b>{item.Name}</b>{item.Detail && <small>{item.Detail}</small>}</span><span>{item.Window}</span></li>)}</ul>
                </section>}
            </div>
            <aside className="event-manage-section event-now__side" aria-label={t("manage.now.start")}>
                <h2>{t("manage.now.start")}</h2>
                <dl>
                    {run.PlannedStartAt && <><dt>{t("manage.now.planned")}</dt><dd>{t("manage.now.about")} <span className="ib-num">{hhmm(run.PlannedStartAt)}</span></dd></>}
                    {run.ReadyBy && <><dt>{t("manage.now.readyBy")}</dt><dd><span className="ib-num">{hhmm(run.ReadyBy)}</span></dd></>}
                    {run.StartMode === "button" && <><dt>{t("manage.now.countdown")}</dt><dd><span className="ib-num">{run.CountdownSeconds}</span> {t("manage.now.seconds")}</dd></>}
                </dl>
                {run.StartMode === "button" && <>
                    <EventButton className="ib-btn ib-btn--primary event-now__start" disabled={!canManage || starting} busy={starting} busyLabel={t("common.busy.starting")} onClick={() => void press()}>{t("manage.now.begin")}</EventButton>
                    {issues.length > 0 && <p className="event-now__hint">{t("manage.now.startAnyway")}</p>}
                </>}
            </aside>
        </div>}
        {phaseNow === "countdown" && <section className="event-manage-section event-now__countdown">
            <p>{t("manage.now.opensIn")}</p>
            <div className="event-now__number ib-num" role="timer" aria-live="off" aria-label={t("manage.now.opensIn")}>{secondsUntil(run.StartsAt, serverNow)}</div>
            <EventButton className="ib-btn" disabled={!canManage || stopping} busy={stopping} busyLabel={t("common.busy.stopping")} onClick={() => void stop()}>{t("manage.now.stopCountdown")}</EventButton>
        </section>}
        {phaseNow === "running" && <>
            <section className="event-now__strip" aria-label={t("manage.now.untilEnd")}>
                <div><small>{t("manage.now.untilEnd")}</small><b className="ib-num" role="timer" aria-live="off">{clockText(secondsUntil(run.EndsAt, serverNow))}</b>{run.EndsAt && <small>{t("manage.now.until", {time: hhmm(run.EndsAt)})}</small>}</div>
            </section>
            <div className="event-now__bar"><EventButton className="ib-btn" disabled={!canManage} onClick={() => setExtending(true)}><Clock aria-hidden="true" />{t("manage.now.extend")}</EventButton></div>
        </>}
        {phaseNow === "over" && <EmptyState message={t("manage.now.over", {time: hhmm(run.EndsAt)})} />}
        {extending && run.EndsAt && <ExtendDialog eventID={eventID} run={run} onClose={() => setExtending(false)} onDone={() => { setExtending(false); toast.success(t("manage.now.extended")); void queryClient.invalidateQueries({queryKey: runKey(eventID)}); }} />}
    </div>;
}

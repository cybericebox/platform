"use client";

import { useT } from "@/i18n/useT"
import {useEffect, useState} from "react";
import Link from "next/link";
import {Clock, Flag, Megaphone, TriangleAlert} from "lucide-react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {getManageBanners} from "@/api/manageBanners";
import {getManageParticipants} from "@/api/manageParticipants";
import {ApiErrorCode} from "@/api/apiErrors";
import {cancelRun, finishRun, getRunState, pressRun, type RunPart, type RunReadiness, type RunState} from "@/api/manageRun";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventButton} from "@/components/ui/EventButton";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {toastFailure} from "@/components/ui/toastApiError";
import {apiErrorText} from "@/api/apiErrors";
import {AnnounceDialog} from "./AnnounceDialog";
import {bannersKey, NowNotices} from "./NowNotices";
import {ExtendDialog} from "./ExtendDialog";
import {ReportsBlock, RunningBlocks} from "./RunningBlocks";
import {useWaitingReports} from "../review/useWaitingReports";
import {useRunPulse} from "./useRunPulse";
import {clockText, effectivePhase, nowParts, secondsUntil, timeLabel} from "./nowModel";

export const runKey = (eventID: string) => ["event-management-run", eventID];

type PeopleIssues = {notRegistered: number; mailFailed: number};

function RoomConflict() {
    const t = useT()
    return <div className="event-now__issue"><TriangleAlert className="ib-icon" aria-hidden="true" /><div><Link href="/manage/schedule"><b>{t("manage.now.issue.room")}</b></Link></div></div>;
}

function Problems({readiness, people, room = false}: {readiness: RunReadiness; people?: PeopleIssues; room?: boolean}) {
    const t = useT()
    return <>
        {room && <RoomConflict />}
        {readiness.UnpublishedTasks > 0 && <div className="event-now__issue"><TriangleAlert className="ib-icon" aria-hidden="true" /><div><Link href="/manage/exercises"><b>{t("manage.now.issue.tasks", {count: readiness.UnpublishedTasks})}</b></Link>{readiness.UnpublishedTaskNames.length > 0 && <small>{readiness.UnpublishedTaskNames.join(", ")}</small>}</div></div>}
        {readiness.StandsNotReady > 0 && <div className="event-now__issue"><TriangleAlert className="ib-icon" aria-hidden="true" /><div><Link href="/manage/labs"><b>{t("manage.now.issue.stands", {count: readiness.StandsNotReady})}</b></Link>{readiness.Teams.length > 0 && <small>{readiness.Teams.join(", ")}</small>}</div></div>}
        {!!people?.notRegistered && <div className="event-now__issue"><TriangleAlert className="ib-icon" aria-hidden="true" /><div><Link href="/manage/people"><b>{t("manage.now.issue.notRegistered", {count: people.notRegistered})}</b></Link></div></div>}
        {!!people?.mailFailed && <div className="event-now__issue"><TriangleAlert className="ib-icon" aria-hidden="true" /><div><Link href="/manage/people?filter=attention"><b>{t("manage.now.issue.mailFailed", {count: people.mailFailed})}</b></Link></div></div>}
    </>;
}

// «Зараз»: before the start, the countdown, the running event. The current part is large, the next one is one line.
export function NowPage() {
    const t = useT()
    const {event, canManage} = useManager();
    const queryClient = useQueryClient();
    const eventID = event.EventID;
    const reports = useWaitingReports(eventID);
    const state = useQuery({
        queryKey: runKey(eventID), queryFn: () => getRunState(eventID), retry: false, refetchOnWindowFocus: true,
        refetchInterval: query => query.state.data && nowParts(query.state.data).current.Phase === "countdown" ? 1000 : 5000,
    });
    const [now, setNow] = useState(() => Date.now());
    const [keepEnd, setKeepEnd] = useState(false);
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState<"" | "start" | "stop">("");
    const [startError, setStartError] = useState("");
    const [extending, setExtending] = useState(false);
    const [announcing, setAnnouncing] = useState<string | null>(null);
    const [finishing, setFinishing] = useState<"closed" | "asked" | "busy">("closed");
    const [finishError, setFinishError] = useState("");
    const offset = state.data ? Date.parse(state.data.Now) - state.dataUpdatedAt : 0;
    const part: RunPart | null = state.data ? nowParts(state.data).current : null;
    const phase = part ? effectivePhase(part, now + offset) : null;
    // A part that waits for its button does not stop the event that already runs: the running view stays above it.
    const eventRuns = !!state.data && part !== state.data.Event && phase !== "open" && effectivePhase(state.data.Event, now + offset) === "open";
    const running = phase === "open" ? part : eventRuns ? state.data!.Event : null;
    const ticking = phase === "countdown" || !!running;
    const pulse = useRunPulse(eventID, !!running).data;
    // People who will not get in: invited without an account, letters that did not go out (the counters of the people list).
    const peopleShown = phase === "waiting" || phase === "upcoming";
    const countsQuery = useQuery({queryKey: ["event-now-people", eventID], queryFn: async () => (await getManageParticipants(eventID, {}, null, 1)).Counts, enabled: peopleShown, retry: false, refetchInterval: 15000, refetchOnWindowFocus: false});
    const counts = countsQuery.data;
    // What stands above the card of the part: the page waits for it, so that nothing is pushed down after it shows.
    const banners = useQuery({queryKey: bannersKey(eventID), queryFn: () => getManageBanners(eventID), retry: false, refetchInterval: 30_000});
    const people: PeopleIssues = {notRegistered: counts?.NotRegistered ?? 0, mailFailed: counts?.MailFailed ?? 0};
    useEffect(() => {
        if (!ticking) return;
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [ticking]);
    const refetch = state.refetch;
    const flipped = !!part && part.Phase === "countdown" && phase === "open";
    useEffect(() => { if (flipped) void refetch(); }, [flipped, refetch]);

    if (state.isError && !state.data) return <EventLoadError message={t("manage.now.loadFailed")} error={state.error} onRetry={() => void state.refetch()} />;
    if (!state.data || !part || !phase || banners.isPending || peopleShown && countsQuery.isPending) return <EventLoading event={event} />;
    const run: RunState = state.data;
    const {next} = nowParts(run);
    const serverNow = now + offset;
    const partID = part.PartID;
    const ready = run.Readiness.Ready;
    const issues = !ready || run.ReservationConflict || people.notRegistered > 0 || people.mailFailed > 0;
    const setState = (value: RunState) => queryClient.setQueryData(runKey(eventID), value);

    async function press(anyway: boolean) {
        if (busy) return;
        setBusy("start"); setStartError("");
        try {
            setState(await pressRun(eventID, {PartID: partID, KeepEnd: keepEnd, StartAnyway: anyway}));
            // The event may have started: the top bar drops the preparation chip.
            void queryClient.invalidateQueries({queryKey: ["event-management-lifecycle", eventID]});
            setAsking(false);
        } catch (failure) {
            // Another part is still open at this time: the press would overlap it.
            const text = (failure as {code?: number}).code === ApiErrorCode.StageOverlap ? t("manage.now.startOverlap") : t("manage.now.startFailed");
            if (asking) setStartError(text); else toastFailure(failure, text);
        } finally { setBusy(""); }
    }
    async function stop() {
        if (busy) return;
        setBusy("stop");
        try { setState(await cancelRun(eventID, {PartID: partID})); }
        catch (failure) { toastFailure(failure, t("manage.now.stopFailed")); }
        finally { setBusy(""); }
    }

    async function finish() {
        setFinishing("busy"); setFinishError("");
        try {
            setState(await finishRun(eventID));
            // The top bar and the schedule read that the event is over.
            void queryClient.invalidateQueries({queryKey: ["event-management-lifecycle", eventID]});
            setFinishing("closed");
            toast.success(t("manage.now.finished"));
        } catch (failure) {
            setFinishError(apiErrorText(failure, t("manage.now.finishFailed")));
            setFinishing("asked");
            void state.refetch();
        }
    }

    const before = phase === "waiting" || phase === "upcoming";
    // The whole event runs, so it can be finished, whatever part is shown.
    const eventOpen = effectivePhase(run.Event, serverNow) === "open";
    const endChoices = part.Press && part.Press.EndKeepEnd ? [false, true] : [false];
    const endShown = part.Press ? (keepEnd && part.Press.EndKeepEnd ? part.Press.EndKeepEnd : part.Press.EndKeepDuration) : part.EndAt;

    return <div className="event-manage-settings event-now">
        <header className="event-manage-heading"><div><h1 className={run.Parts.length > 1 && !eventRuns ? "event-manage-heading__object" : undefined}>{run.Parts.length > 1 && !eventRuns ? part.Name : t("manage.now.title")}</h1></div></header>
        <NowNotices eventID={eventID} now={serverNow} />
        {running && <>
            <section className="event-now__strip" aria-label={t("manage.now.untilEnd")}>
                <div><small>{t("manage.now.untilEnd")}</small><b className="ib-num" role="timer" aria-live="off">{clockText(secondsUntil(running.EndAt, serverNow))}</b>{running.EndAt && <small className="ib-num">{timeLabel(running.StartedAt ?? running.StartAt, serverNow)} – {timeLabel(running.EndAt, serverNow)}</small>}</div>
                {pulse && <>
                    <div><small>{t("manage.now.teamsActive")}</small><b className="ib-num">{pulse.Teams.Active} / {pulse.Teams.Total}</b></div>
                    <div><small>{t("manage.now.solves")}</small><b className="ib-num">{pulse.Solves}</b>{pulse.LastSolveAt && <small className="ib-num">{t("manage.now.lastSolve", {time: timeLabel(pulse.LastSolveAt, serverNow)})}</small>}</div>
                </>}
            </section>
            <div className="event-now__bar">
                <EventButton className="ib-btn" disabled={!canManage || !running.EndAt} onClick={() => setExtending(true)}><Clock aria-hidden="true" />{t("manage.now.extend")}</EventButton>
                <EventButton className="ib-btn" disabled={!canManage} onClick={() => setAnnouncing("")}><Megaphone aria-hidden="true" />{t("manage.now.announce")}</EventButton>
                {eventOpen && <EventButton className="ib-btn ib-btn--danger" disabled={!canManage} onClick={() => { setFinishError(""); setFinishing("asked"); }}><Flag aria-hidden="true" />{t("manage.now.finish")}</EventButton>}
            </div>
        </>}
        {before && <div className={`event-now__grid${issues ? "" : " is-single"}`}>
            {issues && <section className="event-manage-section event-now__problems"><div className="event-manage-section__head"><h2>{t("manage.now.notReady")}</h2></div><Problems readiness={run.Readiness} people={people} room={run.ReservationConflict} /></section>}
            <aside className="event-manage-section event-now__side" aria-label={t("manage.now.start")}>
                <h2>{eventRuns ? part.Name : t("manage.now.start")}</h2>
                <dl>
                    <dt>{t("manage.now.beginAt")}</dt><dd>{phase === "waiting" ? <>{t("manage.now.about")} </> : null}<span className="ib-num">{timeLabel(part.StartAt, serverNow)}</span></dd>
                    {endShown && <><dt>{t("manage.now.endsAt")}</dt><dd><span className="ib-num">{timeLabel(endShown, serverNow)}</span></dd></>}
                </dl>
                <p className="event-now__schedule"><Link className="ib-btn ib-btn--sm" href="/manage/schedule">{t("manage.nav.schedule")}</Link></p>
                {phase === "waiting" && <>
                    {endChoices.length > 1 && <div className="ib-seg event-now__keep" role="group" aria-label={t("manage.now.endsAt")}>
                        <button type="button" aria-pressed={!keepEnd} onClick={() => setKeepEnd(false)}>{t("manage.now.keepDuration")}</button>
                        <button type="button" aria-pressed={keepEnd} onClick={() => setKeepEnd(true)}>{t("manage.now.keepEnd", {time: timeLabel(part.Press!.EndKeepEnd, serverNow)})}</button>
                    </div>}
                    <EventButton className="ib-btn ib-btn--primary event-now__start" disabled={!canManage || !part.Press || !!busy} busy={busy === "start" && !asking} busyLabel={t("common.busy.starting")} onClick={() => ready ? void press(false) : setAsking(true)}>{t("manage.now.begin")}</EventButton>
                </>}
            </aside>
        </div>}
        {/* The blocks of the running event follow the card of a waiting part, so its button is not buried under them. */}
        {running && <>
            {run.ReservationConflict && <RoomConflict />}
            <RunningBlocks eventID={eventID} onAnnounce={text => setAnnouncing(text)} runs={stageID => { const target = stageID ? run.Parts.find(item => item.PartID === stageID) : run.Event; return !!target && effectivePhase(target, serverNow) === "open"; }} />
        </>}
        {phase === "countdown" && <section className="event-manage-section event-now__countdown">
            <p>{t("manage.now.opensIn")}</p>
            <div className="event-now__number ib-num" role="timer" aria-live="off" aria-label={t("manage.now.opensIn")}>{secondsUntil(part.StartAt, serverNow)}</div>
            <EventButton className="ib-btn" disabled={!canManage || !part.CanCancel || !!busy} busy={busy === "stop"} busyLabel={t("common.busy.stopping")} onClick={() => void stop()}>{t("manage.now.stopCountdown")}</EventButton>
        </section>}
        {phase === "closed" && <EmptyState picture="cards" message={t("manage.now.over", {time: timeLabel(part.EndAt, serverNow)})} action={<Link className="ib-btn" href="/manage/results">{t("manage.nav.group.results")}</Link>} />}
        {!running && reports.length > 0 && <div className="event-now__blocks"><ReportsBlock reports={reports} /></div>}
        {next && <p className="event-now__next">{t("manage.now.next", {name: next.Name})} <span className="ib-num">{timeLabel(next.StartAt, serverNow)}</span></p>}
        <ConfirmDialog open={asking} onCancel={() => setAsking(false)} title={t("manage.now.confirmTitle")} confirmLabel={t("manage.now.begin")} busyLabel={t("common.busy.starting")} busy={busy === "start"} error={startError || undefined} onConfirm={() => void press(true)}
            description={t("manage.now.confirmBody")}><Problems readiness={run.Readiness} /></ConfirmDialog>
        {extending && running?.EndAt && <ExtendDialog eventID={eventID} partID={running.PartID} end={running.EndAt} now={serverNow} onClose={() => setExtending(false)} onDone={next => { setState(next); setExtending(false); toast.success(t("manage.now.extended")); }} />}
        <ConfirmDialog tone="danger" open={finishing !== "closed"} onCancel={() => setFinishing("closed")} title={t("manage.now.finishTitle")} description={t("manage.now.finishBody")}
            confirmLabel={t("manage.now.finish")} busyLabel={t("common.busy.finishing")} busy={finishing === "busy"} error={finishError || undefined} onConfirm={() => void finish()} />
        {announcing !== null && <AnnounceDialog eventID={eventID} initialText={announcing} onClose={() => setAnnouncing(null)} onDone={() => { setAnnouncing(null); toast.success(t("manage.now.announced")); void queryClient.invalidateQueries({queryKey: bannersKey(eventID)}); }} />}
    </div>;
}


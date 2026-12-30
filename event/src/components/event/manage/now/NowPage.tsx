"use client";

import {safetyPollMs} from "@/utils/participantSignals";
import { useT } from "@/i18n/useT"
import {useSignal} from "@/utils/signals";
import {tPlural} from "@/i18n/t";
import {useEffect, useState} from "react";
import Link from "next/link";
import {Clock, Megaphone} from "lucide-react";
import {Issue} from "./Issue";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getEventExerciseAttachments} from "@/api/manageChallenges";
import {toast} from "react-hot-toast";
import {getManageBanners} from "@/api/manageBanners";
import {getManageParticipants} from "@/api/manageParticipants";
import {getManageLifecycle} from "@/api/manage";
import {BeforePublish} from "./BeforePublish";
import {ApiErrorCode} from "@/api/apiErrors";
import {cancelRun, finishRun, getRunState, pressRun, type RunPart, type RunReadiness, type RunState} from "@/api/manageRun";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventButton} from "@/components/ui/EventButton";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {toastFailure} from "@/components/ui/toastApiError";
import {apiErrorText} from "@/api/apiErrors";
import {PageAction, PageName} from "../PageLine";
import {PageMenu} from "@ui/page/PageMenu";
import {ModuleCards, NewPeople, RecentActions, TopPlaces} from "./HomeCards";
import {Attention} from "./Attention";
import {NowCard} from "./NowCard";
import {Tiles} from "./Tiles";
import {useOverview} from "./useOverview";
import {useSetup} from "../setup/useSetup";
import {ResultsNotice} from "@/components/event/manage/ResultsNotice";
import {useCanExport} from "@/components/event/manage/managerContext";
import {shortMoment} from "./nowModel";
import {AnnounceDialog} from "./AnnounceDialog";
import {bannersKey, NowNotices} from "./NowNotices";
import {SetupWarnings} from "./SetupWarnings";
import {ExtendDialog} from "./ExtendDialog";
import {ReportsIssue, RunningBlocks} from "./RunningBlocks";
import {useWaitingReports} from "../review/useWaitingReports";
import {useRunPulse} from "./useRunPulse";
import {useFinalResults} from "./FinishedSummary";
import {clockText, effectivePhase, nowParts, secondsUntil, atLabel, timeLabel} from "./nowModel";
import {partLabel} from "@/utils/partLabel";

export const runKey = (eventID: string) => ["event-management-run", eventID];

// How often the run state is asked. With the stream open a press, a finish or a new time comes by itself and only the
// readiness of the machines and tasks has to be asked: often before a start, rarely once the event runs or is over.
function runStateEvery(run: RunState | undefined, live: boolean): number {
    const part = run && nowParts(run).current;
    const countdown = part?.Phase === "countdown";
    if (!live) return countdown ? 1000 : 5000;
    if (countdown) return 5000;
    if (part?.Phase === "waiting" || part?.Phase === "upcoming") return 10_000;
    // Running or closed: the run and the stands tell when it moves.
    return safetyPollMs;
}

// The numbers stop moving once the event is over.
const OVER_EVERY_MS = 300_000;

type PeopleIssues = {notRegistered: number; mailFailed: number};

function RoomConflict() {
    const t = useT()
    return <Issue href="/manage/schedule" title={t("manage.now.issue.room")} />;
}

function Problems({readiness, people, room = false}: {readiness: RunReadiness; people?: PeopleIssues; room?: boolean}) {
    const t = useT()
    return <>
        {room && <RoomConflict />}
        {readiness.UnpublishedTasks > 0 && <Issue href="/manage/modules" title={t("manage.now.issue.tasks", {count: readiness.UnpublishedTasks})} detail={readiness.UnpublishedTaskNames.join(", ")} />}
        {readiness.StandsNotReady > 0 && <Issue href="/manage/stands" title={t("manage.now.issue.stands", {count: readiness.StandsNotReady})} detail={readiness.Teams.join(", ")} />}
        {!!people?.notRegistered && <Issue href="/manage/participants" title={t("manage.now.issue.notRegistered", {count: people.notRegistered})} />}
        {!!people?.mailFailed && <Issue href="/manage/participants?filter=attention" title={t("manage.now.issue.mailFailed", {count: people.mailFailed})} />}
    </>;
}

// «Головна»: the overview of the event before the start, running and after it, as cards over the whole width.
export function NowPage() {
    const t = useT()
    const {event, canManage, runLive = false} = useManager();
    const queryClient = useQueryClient();
    const eventID = event.EventID;
    const reports = useWaitingReports(eventID);
    const overview = useOverview(eventID);
    const canExport = useCanExport();
    const setup = useSetup(eventID);
    const state = useQuery({
        queryKey: runKey(eventID), queryFn: () => getRunState(eventID), retry: false, refetchOnWindowFocus: true,
        refetchInterval: query => runStateEvery(query.state.data, runLive),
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
    const settled = phase === "closed" && !eventRuns;
    // People who will not get in: invited without an account, letters that did not go out (the counters of the people list).
    // The numbers of the overview show them always; the problems with them only before the start.
    const peopleShown = phase === "waiting" || phase === "upcoming";
    const peopleSignalled = useSignal(eventID, "people", true);
    const countsQuery = useQuery({queryKey: ["event-now-people", eventID], queryFn: async () => (await getManageParticipants(eventID, {}, null, 1)).Counts, retry: false, refetchInterval: settled || peopleSignalled ? OVER_EVERY_MS : 15000, refetchOnWindowFocus: false});
    const counts = countsQuery.data;
    // What stands above the card of the part: the page waits for it, so that nothing is pushed down after it shows.
    const banners = useQuery({queryKey: bannersKey(eventID), queryFn: () => getManageBanners(eventID), retry: false, refetchInterval: runLive ? OVER_EVERY_MS : 60_000});
    const people: PeopleIssues = {notRegistered: counts?.NotRegistered ?? 0, mailFailed: counts?.MailFailed ?? 0};
    const lifecycle = useQuery({queryKey: ["event-management-lifecycle", eventID], queryFn: () => getManageLifecycle(eventID), retry: false, refetchOnWindowFocus: false});
    const final = useFinalResults(eventID, phase === "closed" && !eventRuns).data;
    const attachments = useQuery({queryKey: ["event-exercise-attachments", eventID], queryFn: () => getEventExerciseAttachments(eventID), enabled: peopleShown, retry: false, refetchOnWindowFocus: false}).data;
    const modules = (attachments ?? []).filter(item => item.Status === 0 && !item.SupersededAt && !item.DetachedAt).length;
    useEffect(() => {
        if (!ticking && !(phase === "waiting" || phase === "upcoming")) return;
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [ticking, phase]);
    const refetch = state.refetch;
    const flipped = !!part && part.Phase === "countdown" && phase === "open";
    useEffect(() => { if (flipped) void refetch(); }, [flipped, refetch]);

    if (state.isError && !state.data) return <EventLoadError message={t("manage.now.loadFailed")} error={state.error} onRetry={() => void state.refetch()} />;
    if (lifecycle.data?.Status === "not_published") return <BeforePublish eventID={eventID} start={lifecycle.data.StartAt ?? null} end={lifecycle.data.FinishAt ?? null} />;
    if (lifecycle.isPending || !state.data || !part || !phase || banners.isPending || peopleShown && countsQuery.isPending) return <EventLoading event={event} />;
    const run: RunState = state.data;
    const {next} = nowParts(run);
    const serverNow = now + offset;
    const partID = part.PartID;
    const nameOf = (item: RunPart) => partLabel(item, run.Parts);
    const ready = run.Readiness.Ready;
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

    const over = phase === "closed" && !eventRuns;
    const fromNow = (at: string | null) => secondsUntil(at, serverNow);
    // More than a day is said in days, before the start and before the end alike.
    const span = (seconds: number) => seconds < 86400 ? clockText(seconds) : t("manage.now.waitDays", {days: Math.floor(seconds / 86400), clock: clockText(seconds % 86400)});
    const announce = <EventButton className="ib-btn ib-btn--primary" disabled={!canManage} onClick={() => setAnnouncing("")}><Megaphone aria-hidden="true" />{t("manage.now.announce")}</EventButton>;
    const named = run.Parts.length > 1 && !eventRuns;
    const askFinish = () => { setFinishError(""); setFinishing("asked"); };
    const extend = <EventButton className="ib-btn ib-btn--primary" disabled={!canManage} onClick={() => setExtending(true)}><Clock aria-hidden="true" />{t("manage.now.extend")}</EventButton>;
    const startButton = phase === "waiting" && <EventButton className="ib-btn ib-btn--primary" disabled={!canManage || !part.Press || !!busy} busy={busy === "start" && !asking} busyLabel={t("common.busy.starting")} onClick={() => ready ? void press(false) : setAsking(true)}>{t("manage.now.begin")}</EventButton>;
    const report = <Link className="ib-btn ib-btn--primary" href="/manage/results/analytics/report">{t("manage.now.openReport")}</Link>;
    // The one visible button: extending a running event with an end, else starting by hand, else the report of an
    // event that is over, else the announcement.
    const primary = running?.EndAt ? "extend" : !running && phase === "waiting" ? "start" : over ? "report" : "announce";

    const startedAt = running ? running.StartedAt ?? running.StartAt : null;
    const since = (at: string | null) => Math.max(0, Math.floor((serverNow - Date.parse(at ?? "")) / 1000) || 0);
    const short = (at: string | null) => at ? shortMoment(at) : t("manage.now.notSet");
    // The other parts of the event, as dots on its line.
    const partPoints = (from: number, to: number) => run.Parts.filter(item => item.PartID !== null && item.StartAt)
        .map(item => ({item, at: (Date.parse(item.StartAt!) - from) / (to - from) * 100}))
        .filter(({at}) => at > 0 && at < 100)
        .map(({item, at}) => ({key: item.PartID!, at, label: `${nameOf(item)} · ${short(item.StartAt)}`, reached: Date.parse(item.StartAt!) <= serverNow}));
    const line = () => {
        if (running) {
            const from = Date.parse(startedAt ?? ""), to = running.EndAt ? Date.parse(running.EndAt) : serverNow;
            const nowAt = to > from ? Math.min(100, Math.max(0, (serverNow - from) / (to - from) * 100)) : 100;
            return {fill: nowAt, points: [
                {key: "start", at: 0, label: t("manage.now.point.start", {time: short(startedAt)}), main: true, reached: true},
                ...(running.EndAt ? partPoints(from, to) : []),
                {key: "now", at: nowAt, label: t("manage.now.point.now"), main: true, reached: true},
                ...(running.EndAt ? [{key: "end", at: 100, label: t("manage.now.point.end", {time: short(running.EndAt)}), main: true, reached: false}] : []),
            ]};
        }
        if (over) return {fill: 100, points: [
            {key: "start", at: 0, label: t("manage.now.point.start", {time: short(part.StartAt)}), main: true, reached: true},
            {key: "end", at: 100, label: t("manage.now.point.end", {time: short(part.EndAt)}), main: true, reached: true},
        ]};
        // With parts the line is the whole event's: the parts are dots on it.
        const lineEnd = named ? run.Event.EndAt ?? endShown : endShown;
        const start = Date.parse(part.StartAt), end = lineEnd ? Date.parse(lineEnd) : start + (start - serverNow);
        // Not to scale: a short event far ahead would put its start on its end, so the start keeps to where both are read.
        const startAt = Math.min(60, Math.max(25, end > serverNow ? (start - serverNow) / (end - serverNow) * 100 : 60));
        return {fill: 4, points: [
            {key: "now", at: 0, label: t("manage.now.point.now"), main: true, reached: true},
            {key: "start", at: startAt, label: t("manage.now.point.start", {time: short(part.StartAt)}), main: true, reached: false},
            ...partPoints(start, end).map((point, index, all) => ({...point, at: startAt + (index + 1) / (all.length + 1) * (100 - startAt)})),
            {key: "end", at: 100, label: t("manage.now.point.end", {time: short(lineEnd)}), main: true, reached: false},
        ]};
    };
    const {points, fill} = line();
    const duration = over ? Math.max(0, since(part.StartAt) - since(part.EndAt)) : 0;
    const lasted = duration >= 86400 ? t("manage.now.lasted.days", {days: tPlural("countdown.days", Math.floor(duration / 86400))})
        : duration >= 3600 ? t("manage.now.lasted.hours", {hours: Math.floor(duration / 3600), minutes: Math.floor(duration % 3600 / 60)})
        : t("manage.now.lasted.minutes", {minutes: Math.max(1, Math.floor(duration / 60))});
    const partName = named ? `${nameOf(part)} · ` : "";

    // The words of every countdown: what starts or ends, by its name, «о 10:00».
    const startsAt = (part: RunPart, name: string | null) => t(name ? "manage.now.startsAtPart" : "manage.now.startsAt", {part: name ?? "", time: `${phase === "waiting" ? `${t("manage.now.about")} ` : ""}${atLabel(part.StartAt, serverNow)}`});
    const untilEnd = (end: string) => t(named ? "manage.now.untilEndAtPart" : "manage.now.untilEndAt", {part: named ? nameOf(part) : "", time: atLabel(end, serverNow)});
    const nextLine = next && <p className="event-now__next">{t("manage.now.next", {name: nameOf(next)})} <span className="ib-num">{timeLabel(next.StartAt, serverNow)}</span></p>;
    const data = overview.data;
    const numbers = data?.Numbers;
    const teamMode = event.Participation === 1;
    const tile = (value: number | null | undefined, one: string) => ({value: value ?? null, label: tPlural(one, value ?? 0)});
    const participants = tile(numbers?.Participants ?? counts?.Participants, "manage.now.participants");
    const teams = tile(numbers?.Teams, "manage.now.teams");
    const solves = tile(numbers?.Solves ?? pulse?.Solves, "manage.now.solveCount");
    const answers = tile(numbers?.Answers, "manage.now.answers");
    const tiles = running ? [participants, pulse ? {value: `${pulse.Teams.Active} / ${pulse.Teams.Total}`, label: t("manage.now.teamsActive")} : teams, solves, answers]
        : over ? [participants, ...(teamMode ? [teams] : []), solves, answers]
        : [participants, ...(teamMode ? [teams] : []), tile(numbers?.Modules ?? modules, "manage.now.modulesCount"), tile(numbers?.Tasks, "manage.now.tasksCount")];
    const open = data?.Attention?.Violations;
    const violations = open && open.Count > 0 ? open : null;
    const violation = violations && <Issue href={violations.CaseID ? `/manage/fairplay?case=${violations.CaseID}` : "/manage/fairplay"} title={tPlural("manage.now.issue.violations", violations.Count)}
        detail={[t(`manage.fairplay.rule.${violations.Rule}`), violations.TeamName].filter(Boolean).join(" · ") + (over ? `. ${t("manage.now.issue.violationsPlaces")}` : "")} />;
    const summary = setup?.summary;

    return <div className="event-manage-settings event-now">
        <PageName>{t("manage.now.title")}</PageName>
        {/* One button, the rest in «⋯». */}
        {phase !== "countdown" && <PageAction>
            <PageMenu label={t("manage.editor.draft.more")} items={[
                ...(primary !== "announce" ? [{key: "announce", label: t("manage.now.announce"), disabled: !canManage, onSelect: () => setAnnouncing("")}] : []),
                ...(running && canManage && eventOpen ? [{key: "finish", label: t("manage.now.finish"), danger: true, onSelect: askFinish}] : []),
            ]} />
            {primary === "extend" ? extend : primary === "start" ? startButton : primary === "report" ? report : announce}
        </PageAction>}

        {running && <NowCard name={!running.EndAt ? t("manage.now.running") : named ? t("time.partLeft", {part: nameOf(part)}) : t("time.toEnd")} chip={t("manage.now.chip.running")} tone="ok"
            label={running.EndAt ? untilEnd(running.EndAt) : `${partName}${t("manage.now.runningSince", {time: timeLabel(startedAt, serverNow)})}`}
            // Without an end there is no countdown: the clock tells how long it has run.
            big={span(running.EndAt ? fromNow(running.EndAt) : since(startedAt))} timer points={points} fill={fill}>{nextLine}</NowCard>}
        {before && !running && <NowCard name={t("manage.now.start")} chip={t("manage.now.chip.published")} tone="ok"
            label={<Link href="/manage/schedule">{startsAt(part, named ? nameOf(part) : null)}</Link>}
            big={span(fromNow(part.StartAt))} timer points={points} fill={fill}>
            {phase === "waiting" && endShown && <p className="event-now__note">{t("manage.now.endsAtTime", {time: atLabel(endShown, serverNow)})}</p>}
            {phase === "waiting" && endChoices.length > 1 && <div className="ib-seg event-now__keep" role="group" aria-label={t("manage.now.endsAt")}>
                <button type="button" aria-pressed={!keepEnd} onClick={() => setKeepEnd(false)}>{t("manage.now.keepDuration")}</button>
                <button type="button" aria-pressed={keepEnd} onClick={() => setKeepEnd(true)}>{t("manage.now.keepEnd", {time: atLabel(part.Press!.EndKeepEnd, serverNow)})}</button>
            </div>}
            {!running && nextLine}
        </NowCard>}
        {/* While the event already runs the head belongs to it: the next part starts from its own card. */}
        {before && running && <section className="event-now__card event-now__part" aria-label={part.Name}>
            <h2>{part.Name}</h2>
            <Link href="/manage/schedule">{startsAt(part, nameOf(part))}</Link>
            <b className="ib-num" role="timer" aria-live="off">{span(fromNow(part.StartAt))}</b>
            {startButton}
        </section>}
        {phase === "countdown" && <section className="event-now__card event-now__countdown">
            <p>{t("manage.now.opensIn")}</p>
            <div className="event-now__number ib-num" role="timer" aria-live="off" aria-label={t("manage.now.opensIn")}>{fromNow(part.StartAt)}</div>
            <EventButton className="ib-btn" disabled={!canManage || !part.CanCancel || !!busy} busy={busy === "stop"} busyLabel={t("common.busy.stopping")} onClick={() => void stop()}>{t("manage.now.stopCountdown")}</EventButton>
        </section>}
        {over && <NowCard name={t("manage.now.overTitle")} chip={t("manage.now.chip.finished")}
            label={[part.EndAt ? atLabel(part.EndAt, serverNow) : "", duration > 0 ? lasted : ""].filter(Boolean).join(" · ")}
            big={t("manage.now.overTitle")} points={points} fill={fill} />}

        <div className="event-now__row2">
            <Attention title={t(over ? "manage.now.after" : "manage.now.attention")} calm={t("manage.now.calm")}
                foot={before && !running && summary && summary.total > 0 ? <Link className="event-now__prep" href="/manage/setup">
                    <span className="event-now__progress" aria-hidden="true"><span style={{width: `${summary.done / summary.total * 100}%`}} /></span>
                    {t("manage.now.prepared", {done: summary.done, total: summary.total})}
                </Link> : undefined}>
                <NowNotices eventID={eventID} now={serverNow} />
                {before && <Problems readiness={run.Readiness} people={people} />}
                {run.ReservationConflict && !over && <RoomConflict />}
                {before && !running && <SetupWarnings eventID={eventID} />}
                {running && <RunningBlocks eventID={eventID} runs={stageID => { const target = stageID ? run.Parts.find(item => item.PartID === stageID) : run.Event; return !!target && effectivePhase(target, serverNow) === "open"; }} />}
                {violation}
                {!running && <ReportsIssue reports={reports} />}
                {over && final && !final.ParticipantsSee && <Issue quiet href="/manage/results/visibility" title={t("manage.now.issue.showResults")} detail={t("manage.now.issue.showResultsNote")} />}
                {over && final && canManage && <ResultsNotice eventID={eventID} hidden={!final.ParticipantsSee} row />}
                {over && canExport && <Issue quiet href="/manage/results/analytics/report" title={t("manage.now.issue.download")} detail={t("manage.now.issue.downloadNote")} />}
            </Attention>
            <Tiles items={tiles} />
        </div>

        {overview.isError && !data
            ? <EventLoadError message={t("manage.now.loadFailed")} error={overview.error} onRetry={() => void overview.refetch()} />
            : <div className="event-now__pair">
                {running || over ? <>
                    <TopPlaces items={data ? data.Top : undefined} title={t(over ? "manage.now.winners" : "manage.now.summary.places")} />
                    <RecentActions items={data ? data.Recent : undefined} now={serverNow} />
                </> : <>
                    <ModuleCards eventID={eventID} />
                    <NewPeople items={data ? data.NewPeople : undefined} now={serverNow} />
                </>}
            </div>}
        <ConfirmDialog open={asking} onCancel={() => setAsking(false)} title={t("manage.now.confirmTitle")} confirmLabel={t("manage.now.begin")} busyLabel={t("common.busy.starting")} busy={busy === "start"} error={startError || undefined} onConfirm={() => void press(true)}
            description={t("manage.now.confirmBody")}><Problems readiness={run.Readiness} /></ConfirmDialog>
        {extending && running?.EndAt && <ExtendDialog eventID={eventID} partID={running.PartID} end={running.EndAt} now={serverNow} onClose={() => setExtending(false)} onDone={next => { setState(next); setExtending(false); toast.success(t("manage.now.extended")); }} />}
        <ConfirmDialog tone="danger" open={finishing !== "closed"} onCancel={() => setFinishing("closed")} title={t("manage.now.finishTitle")} description={t("manage.now.finishBody")}
            confirmLabel={t("manage.now.finish")} busyLabel={t("common.busy.finishing")} busy={finishing === "busy"} error={finishError || undefined} onConfirm={() => void finish()} />
        {announcing !== null && <AnnounceDialog eventID={eventID} initialText={announcing} onClose={() => setAnnouncing(null)} onDone={() => { setAnnouncing(null); toast.success(t("manage.now.announced")); void queryClient.invalidateQueries({queryKey: bannersKey(eventID)}); }} />}
    </div>;
}


"use client";

import { useT } from "@/i18n/useT"
import {useSyncExternalStore, type ReactNode} from "react";
import {useQuery} from "@tanstack/react-query";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {EmptyState} from "@/components/ui/EmptyState";
import {getResultsBlockScreen, getResultsPageScreen} from "@/api/manageLive";
import {ManageApiError} from "@/api/manage";
import {LiveCanvas} from "@/components/event/live/LiveCanvas";
import {useLiveResults} from "@/components/event/live/useLiveResults";
import {liveResultsForScene, useLiveSceneState} from "@/components/event/live/LiveScreen";
import {liveSceneLayout} from "@/components/event/live/liveScenes";
import {livePhoneWidth} from "@/components/event/live/liveText";
import {useElementSize} from "@/components/event/live/LiveParts";
import {Snowflake} from "lucide-react";
import {useTasksGate} from "@/components/event/useTasksGate";
import {StandardResults} from "@/components/event/results/StandardResults";
import {standardScreen} from "@/components/event/results/standardScreen";
import {clockLabel} from "@/utils/resultsFreeze";
import {usePartNamesAtTheirTime} from "@/components/event/live/usePartNamesAtTheirTime";
import {useParticipantPreview, type ParticipantPreviewState} from "@/components/event/ParticipantPreview";
import {previewProgress, previewResults} from "@/components/event/participation/previewProgress";
import {getPreviewBoard, previewBoardKey} from "@/api/participantPreview";
import type {OwnChallenge} from "@/api/participantChallenges";
import "./resultsBlock.css";

// The theme of the site, as on <html>: the built-in page follows it (a block keeps the theme of its screen).
function watchSiteTheme(changed: () => void) {
    const observer = new MutationObserver(changed);
    observer.observe(document.documentElement, {attributes: true, attributeFilter: ["data-theme"]});
    return () => observer.disconnect();
}
const siteTheme = () => document.documentElement.dataset.theme === "dark" ? "dark" as const : "light" as const;

// A results block of a page: the screen the organizer chose, drawn to the
// width of the page and kept live. Who sees it is decided by the page; what
// it reads is decided by the screen's own blocks. The screen link is never
// part of what the page gets.
// `builtin` is the results page every event has: the same table without a page or a block.
export function ResultsBlock({eventID, page, blockID, preview, builtin, head}: {eventID: string; page?: string; blockID?: string; preview?: boolean; builtin?: boolean;
    // The head of the built-in page: it takes the freeze mark, known only here.
    head?: (mark: ReactNode) => ReactNode}) {
    const t = useT()
    const ref = page && blockID ? {page, block: blockID} : undefined;
    const readable = builtin || !!ref;
    const screen = useQuery({
        queryKey: ["event-results-block", eventID, page, blockID], queryFn: () => ref ? getResultsBlockScreen(eventID, ref) : getResultsPageScreen(eventID),
        enabled: readable && !preview, retry: false, refetchInterval: 60_000, refetchOnWindowFocus: false,
    });
    usePartNamesAtTheirTime({
        queryKey: ["event-results-block", eventID, page, blockID], screen: screen.data, readAt: screen.dataUpdatedAt,
        read: (at, signal) => ref ? getResultsBlockScreen(eventID, ref, at, signal) : getResultsPageScreen(eventID, at, signal),
        lostOn: error => error instanceof ManageApiError && [403, 404].includes(error.status),
        onLost: () => void screen.refetch(),
    });
    const refreshSeconds = screen.data?.Layout.refreshSeconds ?? 10;
    // The demonstration fills the same screen with its own team: nothing of the real table is read.
    const demo = useParticipantPreview(eventID);
    // The results are open to all who may see them; only the demonstration's own tasks wait for the agreement.
    const gate = useTasksGate(eventID);
    const board = useQuery({queryKey: previewBoardKey(eventID), queryFn: () => getPreviewBoard(eventID), enabled: demo.active && gate.open, retry: false, refetchOnWindowFocus: false});
    const demoTasks = gate.closed ? [] : board.data?.Challenges;
    const {results: real} = useLiveResults(eventID, !!screen.data && !demo.active, {block: ref, reader: true, refreshSeconds});
    const [boxRef, box] = useElementSize<HTMLDivElement>();
    const theme = useSyncExternalStore(watchSiteTheme, siteTheme, () => "light" as const);
    const event = screen.data?.Event;
    const results = demo.active ? {data: demoTasks && demoResults(demoTasks, demo.state!, t("participantPreview.joinedTeam"), number => t(event?.Participation === 1 ? "participantPreview.otherTeam" : "participantPreview.member", {number}), event?.StartTime ?? "", event?.FinishTime), isError: board.isError, error: board.error, refetch: board.refetch} : real;
    const state = useLiveSceneState(event ?? placeholderEvent, results.data?.Freeze);
    // The outer box is always there, so its width is measured from the first render: a narrow page (a phone) stacks the
    // blocks, a wide one keeps the screen's own shape.
    // The built-in page keeps the screen's own rows until it is truly narrow: stacked at a tablet's width the rows grow huge.
    const stack = box.width > 0 && box.width <= (builtin ? builtinStackWidth : livePhoneWidth);
    const scene = screen.data && state ? liveSceneLayout(screen.data.Layout, state) : null;
    // The untouched standard screen is read as a page of the site, not as a scaled projector picture.
    const standard = builtin && scene ? standardScreen(scene) : null;
    const frozen = standard && results.data?.Freeze.Applied ? results.data.Freeze.FrozenAt : null;
    return <>
        {head?.(frozen ? <span className="event-results-frozen"><Snowflake aria-hidden="true" />{t("live.freeze.badge", {time: clockLabel(frozen)})}</span> : null)}
        <div className={`ib-block-results${builtin ? " is-page" : ""}`} ref={boxRef}>{body()}</div>
    </>;

    // The built-in page shows its own title first: the logo stays where the page's loader stood.
    function loading(): ReactNode {
        if (builtin) return <EventLoading event={event} page label={t("live.loading")} />;
        return <div className="ib-block-results--loading"><EventLoading event={event} compact label={t("live.loading")} /></div>;
    }

    function body(): ReactNode {
        if (preview || !readable) return <EmptyState picture="table" message={t("content.results.preview")} />;
        // Before the organizer opens the results the server answers 404 (403 when they are hidden from this reader): a calm line, not an error.
        const closedFor = (error: unknown) => error instanceof ManageApiError && [403, 404].includes(error.status);
        if (screen.isError) {
            const closed = closedFor(screen.error);
            return closed
                ? <EmptyState picture="table" message={t("content.results.closed")} />
                : <EventLoadError compact message={t("content.results.loadFailed")} error={screen.error} onRetry={() => void screen.refetch()} />;
        }
        if (!screen.data || !event || !state) return loading();
        if (results.isError && !results.data && closedFor(results.error)) return <EmptyState picture="table" message={t("content.results.closed")} />;
        if (results.isError && !results.data) return <EventLoadError compact message={t("content.results.loadFailed")} error={results.error} onRetry={() => void results.refetch()} />;
        // Nobody on the table yet: the whole page is one empty section, not a screen of empty blocks.
        if (builtin && results.data && !results.data.Scoreboard.length) return <div className="ib-block-results__empty"><EmptyState picture="table" message={t(event.Participation === 1 ? "results.page.emptyTeams" : "results.page.emptyParticipants")} /></div>;
        if (standard) {
            const shown = liveResultsForScene(results.data, state);
            return shown ? <StandardResults event={event} results={shown} lines={standard.lines} theme={theme} />
                : loading();
        }
        if (!scene) return null;
        const layout = builtin ? {...scene, theme} : scene;
        return <div className={`ib-block-results__screen${stack ? " is-stacked" : ""}${builtin ? " is-builtin" : ""}`} data-theme-screen={layout.theme} style={stack || builtin ? undefined : {aspectRatio: `${layout.screen.width} / ${layout.screen.height}`}}>
            <LiveCanvas layout={layout} event={event} stack={stack} reader stages={screen.data.Stages} results={liveResultsForScene(results.data, state)} />
        </div>;
    }
}

const builtinStackWidth = 520;

// The demonstration's table: a few invented teams, so that the page is not empty, and its own team (or the one person)
// once registered. Nothing of the real event is in it.
export function demoResults(tasks: OwnChallenge[], state: ParticipantPreviewState, teamName: string, invented: (number: number) => string, eventStart: string, eventFinish?: string | null) {
    const own = previewResults(previewProgress(tasks, {userID: state.userID, name: teamName, teamID: state.team?.ID, teamName: state.team?.Name || teamName}));
    const registered = state.status === 2;
    const total = tasks.reduce((sum, task) => sum + task.Points, 0) || 500;
    const started = Date.parse(state.startedAt ?? "") || 0;
    const others = [0.8, 0.6, 0.4, 0.2].map((share, index) => ({
        TeamID: `00000000-0000-4000-8000-00000000000${index + 2}`, TeamName: invented(index + 2), Points: Math.round(total * share / 10) * 10, Solved: Math.max(1, Math.round(tasks.length * share)),
    }));
    const Scoreboard = [...others, ...(registered ? own.Scoreboard : [])].sort((x, y) => y.Points - x.Points).map((row, index) => ({...row, Rank: index + 1}));
    // Every invented team got its points in two steps, spread over the time from the start of the event to the start of
    // the demonstration or the finish of the event (an hour, when it has not begun), so the chart has even lines.
    // A demonstration run after the event is drawn inside it: the chart stops at the finish, so no step may lie past it.
    const end = Math.min(started, Date.parse(eventFinish ?? "") || started);
    const from = Math.min(Date.parse(eventStart) || end, end - 3_600_000);
    const at = (share: number) => new Date(from + (end - from) * share).toISOString();
    const steps = others.flatMap((team, index) => [at(0.15 + index * 0.08), at(0.55 + index * 0.1)].map(SolvedAt => ({
        EventTeamID: team.TeamID, EventChallengeID: team.TeamID, ChallengeName: "", Points: team.Points / 2, SolvedAt,
    })));
    // The demonstration's own line stays at nothing until the demonstration begins.
    const mine = own.Scoreboard[0];
    const zero = {EventTeamID: mine.TeamID, EventChallengeID: mine.TeamID, ChallengeName: "", Points: 0, SolvedAt: new Date(end).toISOString()};
    const solves = own.Timeline.map(step => ({...step, SolvedAt: new Date(Math.min(Date.parse(step.SolvedAt), Date.parse(eventFinish ?? "") || Infinity)).toISOString()}));
    return {...own, Scoreboard, Timeline: [...steps, ...(registered ? [zero, ...solves] : [])], TotalTeams: Scoreboard.length, Display: {...own.Display, ChartTeams: Scoreboard.length}};
}

// Until the screen answers there is no event to read the scene from.
const placeholderEvent = {StartTime: new Date(0).toISOString(), FinishTime: null} as unknown as Parameters<typeof useLiveSceneState>[0];

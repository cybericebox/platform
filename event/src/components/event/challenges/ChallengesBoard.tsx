"use client";

import { useT } from "@/i18n/useT"
import {useCallback, useEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EmptyState} from "@/components/ui/EmptyState";
import Link from "next/link";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {getPreviewBoard, previewBoardKey} from "@/api/participantPreview";
import {getOwnBoard, blockingOf, BLOCKS_VIEW, type BoardBlocking, type BigTaskInfo, type BoardStage, type OwnBoard, type OwnChallenge, type ChallengeSubmission, ParticipantChallengeError} from "@/api/participantChallenges";
import {getModeratorsBoard, type ModeratorSubmission} from "@/api/moderatorsBoard";
import {applySubmission, applyModeratorSubmission, reconcileBoard, reconcileChallenges} from "./labLifecycleCache";
import {getManageAccess, getManageConfig} from "@/api/manage";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {useParticipantPreview} from "@/components/event/ParticipantPreview";
import {useParticipantContext} from "@/components/event/ParticipantShell";
import {useGuestEvent} from "@/components/event/GuestShell";
import {usePrivateEvent} from "@/components/event/PrivateEventBootstrap";
import {EventCountdown} from "@/components/event/EventCountdown";
import {eventStarted} from "@/components/event/useLiveSchedule";
import {useAddressSearch} from "@/utils/useAddressSearch";
import {boardPollMs, clockSpreadMs} from "./boardPoll";
import {StageTimers} from "./StageTimers";
import {TeamConfirmPrompt} from "@/components/event/participation/TeamConfirmPrompt";
import {NotParticipant} from "@/components/event/participation/NotParticipant";
import {useParticipation} from "@/components/event/participation/participationRules";
import {BoardFilterBar} from "./BoardFilterBar";
import {EventLoading} from "@/components/event/EventLoading";
import {TeamNotice} from "@/components/event/fairplay/TeamNotice";
import {EventBanner} from "@/components/event/EventBanner";
import {EventVpnProvider} from "@/components/event/vpn/EventVpn";
import {TilesBoard} from "./ChallengeBoards";
import {BigTaskList} from "./BigTaskList";
import {PartWaiting} from "./PartWaiting";
import {TaskPage} from "./TaskPage";
import {WaitingPage} from "./WaitingPage";
import {BlockedPage} from "./BlockedPage";
import {buildBigTasks, hasIntro, lockLabel, storyLine} from "./bigTaskModel";
import {ChallengeModal, type BoardMode} from "./ChallengeModal";
import type {HintChargeMode} from "./hintModel";
import { tPlural } from "@/i18n/t";
import {
    applyBoardFilters, boardStatus, boardFilterSearch, DEFAULT_BOARD_FILTERS, formatClock, missingMembers,
    parseBoardFilters, type BoardFilters, isTheory,
} from "./challengeBoardModel";

// The browser clock never starts the event: `due` only says it is time to ask the server, and the tasks show by its
// answer. A browser clock behind the server is corrected by the server's status.
function useClock(event: PublicEventInfo | null) {
    const [now, setNow] = useState(() => Date.now());
    const due = !!event && (Date.parse(event.StartTime) <= now || eventStarted(event));
    const finished = !!event?.FinishTime && Date.parse(event.FinishTime) <= now;
    // Tick until the finish so flag submission closes on time (U2).
    const ticking = !!event && (!due || (!!event.FinishTime && !finished));
    useEffect(() => {
        if (!ticking) return;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [ticking]);
    return {due, finished};
}

export const startBoardSpreadMs = 2_000;

// Every waiting page reaches the start in the same second: each holds its first read back by a random moment. A page
// opened after the start reads at once.
function useSpreadStart(waiting: boolean, due: boolean): boolean {
    const [held, setHeld] = useState(false);
    if (waiting && !held) setHeld(true);
    useEffect(() => {
        if (!held || !due) return;
        const timer = setTimeout(() => setHeld(false), Math.random() * startBoardSpreadMs);
        return () => clearTimeout(timer);
    }, [held, due]);
    return due && !held;
}

// The server's "not yet": the event has not started for it, whatever the browser clock says.
const notOpenCode = 71108;
const notOpen = (error: unknown) => error instanceof ParticipantChallengeError && error.code === notOpenCode;

// The stage, status and group filters live in the URL (?stage=…&status=…&group=…), so a reload or a link keeps them.
function useBoardFilters(): [BoardFilters, (next: BoardFilters) => void] {
    const address = useAddressSearch();
    const [filters, setFilters] = useState<BoardFilters>(() => parseBoardFilters(typeof window === "undefined" ? "" : window.location.search));
    // the address can change under the board (a link to this page, «back»): follow it
    const [seen, setSeen] = useState(address);
    if (seen !== address) {
        setSeen(address);
        setFilters(parseBoardFilters(address));
    }
    const update = (next: BoardFilters) => {
        setFilters(next);
        if (typeof window === "undefined") return;
        const {pathname, search, hash} = window.location;
        window.history.replaceState(window.history.state, "", `${pathname}${boardFilterSearch(search, next)}${hash}`);
    };
    return [filters, update];
}

// The open big task lives in the URL (?task=…), so a reload or a link keeps it; the back button closes it.
function useOpenTask(): [string | null, (key: string | null) => void] {
    const address = useAddressSearch();
    const [key, setKey] = useState<string | null>(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("task"));
    const [seen, setSeen] = useState(address);
    if (seen !== address) {
        setSeen(address);
        setKey(new URLSearchParams(address).get("task"));
    }
    const open = useCallback((next: string | null) => {
        setKey(next);
        const params = new URLSearchParams(window.location.search);
        if (next) params.set("task", next); else params.delete("task");
        // A module opened anew starts from its beginning, not from the task looked at last.
        params.delete("q");
        const query = params.toString();
        window.history.pushState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
    }, []);
    return [key, open];
}

// A failed background poll with data on screen is a toast; the board and an open modal stay (only the first load shows LoadError).
function useRefreshFailedToast(failed: boolean, at: number) {
    const t = useT()
    useEffect(() => {
        if (failed) toast.error(t("challenges.refreshFailed"), {id: "event-challenges-refresh"});
    }, [t, failed, at]);
}

// The page has no visible title (the menu already says where we are) and no points or place: those are on the result screens.
function Page({banners, countdown, children}: {banners?: ReactNode; countdown?: ReactNode; children?: ReactNode}) {
    const t = useT()
    return <div className="event-challenges">
        {banners && <div className="ib-banner-stack event-challenges__banners">{banners}</div>}
        <h1 className="ib-sr">{t("challenges.title")}</h1>
        {countdown}
        {children}
    </div>;
}

export function Board({eventID, mode, challenges, stages = [], nextOpensAt = null, teamMode, finished, showDifficulty, showHints, hintChargeMode, onRefresh, onSolved, banners, countdown, view = "list", eventFinish = null, bigTasks = [], blocking = [], partCountdown = null, waiting = false, onClockZero = onRefresh}: {
    eventID: string; mode: BoardMode; challenges: OwnChallenge[]; stages?: BoardStage[]; nextOpensAt?: string | null; teamMode: boolean; finished: boolean;
    // «list»: the big tasks with their progress; «tiles»: every question as a tile (the organizer's choice). eventFinish: the event's closing time, to show a task's own only when it differs.
    view?: "list" | "tiles"; eventFinish?: string | null; bigTasks?: BigTaskInfo[]; blocking?: BoardBlocking[];
    // The start of a part whose button was pressed (the board is empty until then), and a part that is open without the team.
    partCountdown?: string | null; waiting?: boolean; onClockZero?: () => void;
    showDifficulty: boolean; showHints: boolean; hintChargeMode?: HintChargeMode; onRefresh: () => void; onSolved?: (challengeID: string, result: ChallengeSubmission | ModeratorSubmission) => void; banners?: ReactNode; countdown?: ReactNode;
}) {
    const t = useT()
    const [selectedID, setSelectedID] = useState<string | null>(null);
    const [preparingID, setPreparingID] = useState<string | null>(null);
    const openingChanged = useCallback((id: string, preparing: boolean) => setPreparingID(current => preparing ? id : current === id ? null : current), []);
    const [acceptedID, setAcceptedID] = useState<string | null>(null);
    useEffect(() => {
        if (!acceptedID) return;
        const timer = window.setTimeout(() => setAcceptedID(null), 1700);
        return () => window.clearTimeout(timer);
    }, [acceptedID]);
    const [filters, setFilters] = useBoardFilters();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the helpers inside read the language; t changes with it
    const tasks = useMemo(() => buildBigTasks(challenges, bigTasks), [t, challenges, bigTasks]);
    const visible = useMemo(() => applyBoardFilters(challenges, filters, stages), [challenges, filters, stages]);
    const staged = useMemo(() => applyBoardFilters(challenges, {...filters, status: ""}, stages), [challenges, filters, stages]);
    const selected = challenges.find(item => item.EventChallengeID === selectedID) ?? null;
    const toolbar = <BoardFilterBar filters={filters} stages={stages} hasClosed={challenges.some(item => boardStatus(item, stages) === "closed")} hasUnstaged={challenges.some(item => !item.StageID)} onChange={setFilters} />;
    const emptyMessage = nextOpensAt && (filters.status === "" || filters.status === "open") && !filters.stage
        ? t("challenges.stage.emptyBreak", {time: formatClock(nextOpensAt)})
        : t("challenges.filter.empty");
    const [taskKey, openTask] = useOpenTask();
    const current = taskKey ? tasks.find(task => task.key === taskKey && !task.lock) ?? null : null;
    // The tiles show single tasks: the intro of the module is one click from the open task.
    const selectedModule = tasks.find(task => task.challenges.some(item => item.EventChallengeID === selectedID));
    const openIntro = selectedModule && hasIntro(selectedModule) ? () => { setSelectedID(null); setPreparingID(null); openTask(selectedModule.key); } : undefined;
    const open = (challenge: OwnChallenge) => {
        // Reserve the existing tile loader in the activation render, before the
        // modal observer reports readiness. Only this selected task polls.
        setPreparingID(challenge.Infrastructure && !challenge.Lab?.LogicalClosed && !challenge.Closed && !finished ? challenge.EventChallengeID : null);
        setSelectedID(challenge.EventChallengeID);
    };
    // The tiles stand under their modules, in the order of the list view; a module with nothing to show under the
    // filters leaves the board, one whose tasks are all solved keeps its name under «open», a closed one says what opens it.
    const unfiltered = !filters.status && !filters.stage;
    const sections = tasks.flatMap(task => {
        const mine = task.challenges.filter(item => staged.includes(item));
        const shown = task.challenges.filter(item => visible.includes(item)).map(item => item.EventChallengeID === preparingID && item.EventChallengeID === selectedID
            ? {...item, Locked: true, LockedBusy: true, LockedNote: t("challenges.lab.starting")} : item);
        const done = filters.status === "open" && mine.length > 0 && mine.every(item => isTheory(item) || boardStatus(item, stages) === "solved");
        if (!shown.length && !done && !(task.lock && unfiltered)) return [];
        return [{
            key: task.key, name: task.title, legend: task.lock ? "" : storyLine(task), visible: shown, over: task.over && !task.finished,
            lock: task.lock ? lockLabel(task.lock) : null,
            onIntro: !task.lock && hasIntro(task) ? () => openTask(task.key) : null,
        }];
    });
    const board = {sections, showDifficulty, acceptedID, onOpen: open, toolbar, emptyMessage, onResetFilters: () => setFilters(DEFAULT_BOARD_FILTERS)};
    const taskModal = {blocking, eventID, mode, teamMode, finished, showDifficulty, showHints, hintChargeMode,
        onAccepted: (challengeID: string, result: ChallengeSubmission | ModeratorSubmission) => { setAcceptedID(challengeID); onSolved?.(challengeID, result); onRefresh(); },
        onRejected: onRefresh, onHintUnlocked: onRefresh};
    return <Page banners={banners} countdown={countdown}>
        {!challenges.length && blockingOf(blocking, BLOCKS_VIEW).length ? <BlockedPage items={blockingOf(blocking, BLOCKS_VIEW)} /> : !challenges.length ? <PartWaiting startsAt={partCountdown} waiting={waiting} onZero={onClockZero} /> : current ? <TaskPage task={current} stages={stages} onBack={() => openTask(null)} modal={taskModal} /> : view === "tiles" ? <TilesBoard {...board} /> : <BigTaskList tasks={tasks} blocking={blocking} eventFinish={eventFinish} onOpen={task => openTask(task.key)} />}
        {!current && <ChallengeModal blocking={blocking} onIntro={openIntro} challenge={selected} stage={stages.find(item => item.ID === selected?.StageID) ?? null} eventID={eventID} mode={mode} teamMode={teamMode} finished={finished}
            showDifficulty={showDifficulty} showHints={showHints} hintChargeMode={hintChargeMode}
            onOpeningChange={openingChanged}
            onClose={() => {setSelectedID(null); setPreparingID(null);}}
            onAccepted={(challengeID, result) => { setAcceptedID(challengeID); onSolved?.(challengeID, result); onRefresh(); }}
            onRejected={onRefresh}
            onHintUnlocked={onRefresh} />}
    </Page>;
}

function PreviewBoard({event}: {event: PublicEventInfo}) {
    const t = useT()
    const preview = useParticipantPreview(event.EventID);
    const queryClient = useQueryClient();
    const board = useQuery({queryKey: previewBoardKey(event.EventID), queryFn: () => getPreviewBoard(event.EventID), retry: false, refetchInterval: 10000});
    useRefreshFailedToast(board.isError && !!board.data, board.errorUpdatedAt);
    if (!board.data) return <Page>{board.isPending ? <EventLoading label={t("challenges.loading")} /> : <EventLoadError message={t("challenges.loadFailed.title")} error={board.error} onRetry={() => void board.refetch()} />}</Page>;
    // A dynamic task has no addresses until its lab runs: while “Show tasks” launches the labs its card shows the loader
    // and does not open. With no run once the launch is over (failed, ended) it opens, so the task's own start button can retry.
    const launching = preview.infraBusy === "starting";
    const challenges = board.data.Challenges.map(task => launching && task.PreviewDynamic && !task.PreviewRunID && task.PreviewCanStart === true
        ? {...task, Locked: true, LockedNote: t("challenges.preview.startingInfra"), LockedBusy: true}
        : task);
    // The separate test list of the organizers keeps the tiles: its tasks are single questions without a big task around them.
    return <Board view="tiles" eventID={event.EventID} mode="preview" bigTasks={board.data.BigTasks} challenges={challenges} teamMode={event.Participation === 1} finished={false}
            showDifficulty={preview.config?.ShowDifficulty ?? true} showHints hintChargeMode={preview.config?.HintChargeMode}
            banners={<EventBanner title={t("challenges.preview.note")} />} onRefresh={() => void board.refetch()}
            onSolved={(id, result) => {
                if (!result.Correct) return;
                const at = new Date().toISOString();
                queryClient.setQueryData<OwnBoard>(previewBoardKey(event.EventID), current => current && ({...current, Challenges: current.Challenges.map(task => task.EventChallengeID === id ? {...task, SolvedAt: at, AwardedPoints: task.Points, SolveCount: 1} : task)}));
            }} />;
}

function ModeratorsBoard({event, finished}: {event: PublicEventInfo; finished: boolean}) {
    const t = useT()
    const preview = useParticipantPreview(event.EventID);
    const queryClient = useQueryClient();
    const access = useQuery({queryKey: ["event-management-access", event.EventID], queryFn: () => getManageAccess(event.EventID), retry: false, refetchOnWindowFocus: false});
    const board = useQuery({queryKey: ["event-moderators-board", event.EventID], queryFn: async ({signal}) => {
        const response = await getModeratorsBoard(event.EventID);
        signal.throwIfAborted();
        return reconcileChallenges(queryClient, "moderators", event.EventID, response);
    }, select: data => preview.active ? data.filter(item => item.BoardPublished !== false) : data, enabled: !!access.data?.CanManage, retry: false, refetchInterval: 30000});
    useRefreshFailedToast(board.isError && !!board.data, board.errorUpdatedAt);
    const config = useQuery({queryKey: ["event-management-config", event.EventID], queryFn: () => getManageConfig(event.EventID), enabled: !!access.data?.CanManage, retry: false, refetchOnWindowFocus: false});
    if (access.isPending) return <EventLoading label={t("challenges.loading")} />;
    // Staff without the manage right cannot register for their own event either: no “Join” for them.
    if (access.data && !access.data.CanManage) return <Page><EmptyState picture="cards" message={t("challenges.viewerOnly")} /></Page>;
    if (!access.data?.CanManage) return <Page><NotParticipant eventID={event.EventID} message={t("challenges.participantsOnly")} action={t("challenges.join")} /></Page>;
    const banner = preview.active ? undefined : <EventBanner title={t("challenges.moderators.bannerTitle")} message={t("challenges.moderators.bannerMessage")} />;
    if (!board.data) {
        return <Page banners={banner}>{board.isPending
            ? <EventLoading label={t("challenges.loading")} />
            : <EventLoadError message={t("challenges.moderators.unavailableTitle")} error={board.error} onRetry={() => void board.refetch()} />}</Page>;
    }
    return <EventVpnProvider eventID={event.EventID} eventTag={event.Tag} enabled={access.data.InfrastructureAllowed && board.data.some(item => item.Infrastructure)} moderators>
        <Board eventID={event.EventID} mode="moderators" view={config.data?.BoardView ?? "list"} challenges={board.data} teamMode={event.Participation === 1} finished={finished} showDifficulty={preview.config?.ShowDifficulty ?? true} showHints hintChargeMode={preview.config?.HintChargeMode}
            onRefresh={() => void board.refetch()} banners={banner}
            onSolved={(id, result) => applyModeratorSubmission(queryClient, event.EventID, id, result, new Date().toISOString())} />
    </EventVpnProvider>;
}

export function ChallengesBoard() {
    const t = useT()
    const queryClient = useQueryClient();
    const participant = useParticipantContext();
    const guestEvent = useGuestEvent();
    const privateEvent = usePrivateEvent();
    const event = participant?.event ?? guestEvent ?? privateEvent;
    const preview = useParticipantPreview(event?.EventID);
    const {due, finished} = useClock(event);
    const mayAsk = useSpreadStart(!!event && !due, due);
    const info = participant?.participantInfo;
    const ownTeam = participant?.ownTeam ?? null;
    const teamMode = event?.Participation === 1;
    const admitted = ownTeam ? ownTeam.Admitted !== false : false;
    const [spread] = useState(() => 0.8 + 0.4 * Math.random());
    const teamParticipation = useParticipation(event?.EventID, !preview.active && !!participant && !!ownTeam && !ownTeam.Formed);
    const needsConfirmation = teamParticipation.data?.TeamNeedsConfirmation === true;
    const challenges = useQuery({
        queryKey: ["event-own-challenges", event?.EventID],
        queryFn: async ({signal}) => {
            const response = await getOwnBoard(event!.EventID);
            signal.throwIfAborted();
            return reconcileBoard(queryClient, "participant", event!.EventID, response);
        },
        enabled: !preview.active && !!participant && !!event && mayAsk && !!ownTeam && admitted && !!ownTeam.Formed,
        retry: false,
        refetchInterval: query => spread * (notOpen(query.state.error) ? 10_000 : boardPollMs(query.state.data, event ? Date.now() - Date.parse(event.StartTime) : 0)),
        // A tab in the background is not polled: it reads the board again as soon as it is looked at.
        refetchOnWindowFocus: "always",
    });
    // The stage clocks count against the server's time; the board is refetched at the next stage boundary, so it never polls for it.
    // A start the organizer moved later closes a board already read.
    const closed = notOpen(challenges.error);
    const board: OwnBoard | undefined = closed ? undefined : challenges.data;
    const started = (!!event && eventStarted(event)) || !!board;
    const offset = board ? Date.parse(board.ServerNow) - challenges.dataUpdatedAt : 0;
    const nextChangeAt = board?.NextChangeAt ?? null;
    const refetchBoard = challenges.refetch;
    useEffect(() => {
        if (!nextChangeAt) return;
        const delay = Date.parse(nextChangeAt) - (Date.now() + offset) + 500;
        if (!Number.isFinite(delay) || delay > 2_000_000_000) return;
        const timer = setTimeout(() => void refetchBoard(), Math.max(delay, 500) + Math.random() * clockSpreadMs);
        return () => clearTimeout(timer);
    }, [nextChangeAt, offset, refetchBoard]);
    // A clock of the page reached zero: every page of the event does at the same moment, so the read is spread.
    const clockTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const refetchAtZero = useCallback(() => {
        clearTimeout(clockTimer.current);
        clockTimer.current = setTimeout(() => void refetchBoard(), Math.random() * clockSpreadMs);
    }, [refetchBoard]);
    useEffect(() => () => clearTimeout(clockTimer.current), []);

    useRefreshFailedToast(challenges.isError && !closed && !!challenges.data, challenges.errorUpdatedAt);
    if (!event) return <EventLoading label={t("challenges.loading")} />;
    if (preview.active) {
        // The test tasks are staff's own: unless “Show tasks” is off they show whatever the simulated registration, team and event phase say.
        if (preview.state!.tasks) return <PreviewBoard event={event} />;
        if (preview.state!.status !== 2) return <Page><EmptyState picture="cards" message={t("challenges.participantsOnly")} action={<Link className="ib-btn ib-btn--primary" href="/join">{t("challenges.join")}</Link>} /></Page>;
        if (event.Participation === 1 && !preview.state!.team) return <Page banners={<EventBanner title={t("challenges.noTeam.title")} message={t("challenges.noTeam.message")} action={<Link className="ib-btn ib-btn--sm ib-btn--primary" href="/participation?tab=team">{t("challenges.noTeam.action")}</Link>} />} />;
        if (event.Participation === 1 && !preview.state!.team?.Formed) return <Page><EmptyState picture="cards" message={t("challenges.preparing")} action={<Link className="ib-btn ib-btn--primary" href="/participation?tab=team">{t("challenges.myParticipation")}</Link>} /></Page>;
        return <PreviewBoard event={event} />;
    }
    if (!participant) return <ModeratorsBoard event={event} finished={finished} />;

    const finishedBanner = finished && <EventBanner title={t("challenges.finished.title")} message={t("challenges.finished.message")} />;
    if (teamMode && !ownTeam) {
        return <Page banners={<EventBanner title={t("challenges.noTeam.title")} message={t("challenges.noTeam.message")} action={<Link className="ib-btn ib-btn--sm ib-btn--primary" href="/participation">{t("challenges.noTeam.action")}</Link>} />} />;
    }
    if (!ownTeam) return <Page><EmptyState picture="cards" message={t("challenges.preparing")} /></Page>;
    if (!admitted) {
        const missing = missingMembers(ownTeam.MemberCount, ownTeam.MinTeamSize ?? info?.MinTeamSize);
        const title = missing > 0 ? tPlural("team.notAdmitted.missing", missing) : t("team.notAdmitted.title");
        return <Page banners={<EventBanner tone="warning" title={title} message={t("challenges.notAdmitted.message")} action={<Link className="ib-btn ib-btn--sm" href="/participation">{t("challenges.myParticipation")}</Link>} />} />;
    }
    const countdown = <div className="event-challenges__timers">
        <EventCountdown event={event} hint={t("countdown.start.challenges")} showFinished={false} />
        {board && <StageTimers board={board} offset={offset} onZero={refetchAtZero} />}
    </div>;
    if (!started) return <Page><WaitingPage event={event} /></Page>;
    // A late-join team waits for its captain: the captain is asked to confirm, the members told to wait. Where
    // the start forms every team nothing about confirmation is shown.
    // Until the participation rules are known, the crest loader holds the block: no "preparing" state that swaps.
    if (!ownTeam.Formed && teamParticipation.isPending) return <Page countdown={countdown}><EventLoading label={t("challenges.loading")} /></Page>;
    if (!ownTeam.Formed) return needsConfirmation
        ? <Page banners={<TeamConfirmPrompt eventID={event.EventID} />} countdown={countdown} />
        : <Page countdown={countdown}><EmptyState picture="cards" message={t("challenges.preparing")} /></Page>;
    // Not open for the server although the event reads as started: keep waiting; after the finish there is nothing to read.
    if (closed) return finished ? <Page banners={finishedBanner || undefined} /> : <Page><WaitingPage event={event} /></Page>;
    if (!board) {
        return <Page banners={finishedBanner || undefined} countdown={countdown}>{challenges.isPending
            ? <EventLoading label={t("challenges.loading")} />
            : <EventLoadError message={t("challenges.loadFailed.title")} error={challenges.error} onRetry={() => void challenges.refetch()} />}</Page>;
    }

    return <Board eventID={event.EventID} mode="participant" challenges={board.Challenges} stages={board.Stages} nextOpensAt={board.NextOpensAt} teamMode={teamMode} finished={finished}
        showDifficulty={info?.ShowDifficulty ?? true} showHints hintChargeMode={info?.HintChargeMode}
        view={info?.BoardView ?? "list"} eventFinish={event.FinishTime} bigTasks={board.BigTasks} blocking={board.Blocking} partCountdown={board.Countdown?.StartsAt ?? null} waiting={board.Waiting}
        onRefresh={() => void challenges.refetch()} onClockZero={refetchAtZero} banners={finishedBanner || ownTeam.Notice ? <>{finishedBanner}<TeamNotice notice={ownTeam.Notice} /></> : undefined} countdown={countdown}
        onSolved={(id, result) => applySubmission(queryClient, event.EventID, id, result, new Date().toISOString())} />;
}

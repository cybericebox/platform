"use client";

import {ApiErrorCode} from "@/api/apiErrors";
import { useT } from "@/i18n/useT"
import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {safetyPollMs, useParticipantLive} from "@/utils/participantSignals";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EmptyState} from "@/components/ui/EmptyState";
import Link from "next/link";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {getPreviewBoard, previewBoardKey} from "@/api/participantPreview";
import {getOwnBoard, blockingOf, BLOCKS_VIEW, type BoardBlocking, type BigTaskInfo, type BoardStage, type OwnBoard, type OwnChallenge, type ChallengeSubmission, ParticipantChallengeError} from "@/api/participantChallenges";
import {getModeratorsBoard, type ModeratorSubmission} from "@/api/moderatorsBoard";
import {applySubmission, applyModeratorSubmission, reconcileBoard, reconcileChallenges} from "./labLifecycleCache";
import {getManageConfig} from "@/api/manage";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {useParticipantPreview} from "@/components/event/ParticipantPreview";
import {useParticipantContext} from "@/components/event/ParticipantShell";
import {useGuestEvent} from "@/components/event/GuestShell";
import {usePrivateEvent} from "@/components/event/PrivateEventBootstrap";
import {eventStarted} from "@/components/event/useLiveSchedule";
import {useAddress, useAddressSearch} from "@/utils/useAddressSearch";
import {leaveToList, placeAddress, readPlace, writePlace} from "./boardAddress";
import {NotFoundScreen} from "@/components/event/NotFoundScreen";
import {boardPollMs, clockSpreadMs, closedBoardPollMs} from "./boardPoll";
import {StageTimers} from "./StageTimers";
import {TeamConfirmPrompt} from "@/components/event/participation/TeamConfirmPrompt";
import {ApplicationState, NotParticipant} from "@/components/event/participation/NotParticipant";
import {useParticipation} from "@/components/event/participation/participationRules";
import {NoTeamScene} from "@/components/event/participation/NoTeamScene";
import {BoardFilterBar} from "./BoardFilterBar";
import {PageHeader} from "@/host/components/ui/page-header";
import {EventLoading} from "@/components/event/EventLoading";
import {TeamNotice} from "@/components/event/fairplay/TeamNotice";
import {EventBanner} from "@/components/event/EventBanner";
import {EventVpnProvider} from "@/components/event/vpn/EventVpn";
import {TilesBoard} from "./ChallengeBoards";
import {PartWaiting} from "./PartWaiting";
import {TaskPage} from "./TaskPage";
import {ModuleList} from "./ModuleList";
import {WaitingPage} from "./WaitingPage";
import {BreakMark} from "./BreakLine";
import {BreakScene, FinishScene, StateScene} from "./StateScene";
import {useManageAccess} from "@/components/event/useManageAccess";
import {useDemoBlocking} from "@/components/event/demoGates";
import {byOrder, modulesHref, useModulePlanning, type ModuleControl, type ModuleOrder} from "./modulePlanning";
import {useBreakUntil} from "@/components/event/useBreak";
import {BlockedPage} from "./BlockedPage";
import {useTasksGate} from "@/components/event/useTasksGate";
import {buildBigTasks, hasIntro, lockLabel, type BigTask} from "./bigTaskModel";
import {ChallengeModal, type BoardMode} from "./ChallengeModal";
import {pointsLabel, type HintChargeMode} from "./hintModel";
import { tPlural } from "@/i18n/t";
import {
    applyBoardFilters, boardStatus, boardFilterSearch, DEFAULT_BOARD_FILTERS, formatClock, missingMembers, exceededMaximum,
    parseBoardFilters, type BoardFilters, isTheory, isDone, noPoints, isUnscored,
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
const notOpenCode = 1108;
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

// The open module lives in the address, so a reload or a link keeps it; the back button closes it.
function useOpenTask(tasks: BigTask[], listView: boolean): [string | null, (key: string | null) => void] {
    const address = useAddress();
    const read = () => readPlace(tasks, listView).module;
    const [key, setKey] = useState<string | null>(read);
    const [seen, setSeen] = useState(address);
    if (seen !== address) {
        setSeen(address);
        setKey(read());
    }
    const open = (next: string | null) => {
        setKey(next);
        // A module opened anew starts from its beginning, not from the task looked at last.
        if (next) writePlace(tasks, next, null, "push"); else leaveToList(tasks);
    };
    return [key, open];
}

const CLOSED_POLL_MS = 30_000;

// The task opened from the tiles lives in the address too: «back» closes it and a reload keeps it.
function useOpenTile(tasks: BigTask[], listView: boolean): [string | null, (id: string | null) => void] {
    const address = useAddress();
    const read = () => readPlace(tasks, listView).q;
    const [id, setID] = useState<string | null>(read);
    const [seen, setSeen] = useState(address);
    if (seen !== address) {
        setSeen(address);
        setID(read());
    }
    const open = (next: string | null) => {
        setID(next);
        if (next) writePlace(tasks, null, next, "push"); else leaveToList(tasks);
    };
    return [id, open];
}

// A failed background poll with data on screen is a toast; the board and an open modal stay (only the first load shows LoadError).
function useRefreshFailedToast(failed: boolean, at: number) {
    const t = useT()
    useEffect(() => {
        if (failed) toast.error(t("challenges.refreshFailed"), {id: "event-challenges-refresh"});
    }, [t, failed, at]);
}

// The head of the page is its name, the filters stand in a row under it; no points or place: those are on the result screens.
// `titled` is off where something else names the page (an open module or task) or a state picture fills it.
function Page({titled = false, modules = false, own = null, line, banners, countdown, children}: {titled?: boolean; /** Stands on the ground of the list of modules while that list is closed. */ modules?: boolean; own?: number | null; line?: ReactNode; banners?: ReactNode; countdown?: ReactNode; children?: ReactNode}) {
    const t = useT()
    return <div className={modules ? "event-challenges is-modules" : "event-challenges"}>
        {titled ? <PageHeader title={t("challenges.title")} onTitleLine="always" actions={own !== null && <span className="event-challenges__total">{pointsLabel(own)}</span>} /> : <h1 className="ib-sr">{t("challenges.title")}</h1>}
        {line}
        {banners && <div className="ib-banner-stack event-challenges__banners">{banners}</div>}
        {countdown}
        {children}
    </div>;
}

export function Board({eventID, mode, challenges: read, stages = [], nextOpensAt = null, teamMode, finished, showDifficulty, showHints, hintChargeMode, onRefresh, onSolved, banners, countdown, view = "list", eventFinish = null, bigTasks = [], blocking = [], partCountdown = null, waiting = false, partFrom = null, showCountdown = true, planning, order, onClockZero = onRefresh, clock, scene, breakUntil = null}: {
    eventID: string; mode: BoardMode; challenges: OwnChallenge[]; stages?: BoardStage[]; nextOpensAt?: string | null; teamMode: boolean; finished: boolean;
    // «list»: the big tasks with their progress; «tiles»: every question as a tile (the organizer's choice). eventFinish: the event's closing time, to show a task's own only when it differs.
    view?: "list" | "tiles" | "columns"; eventFinish?: string | null; bigTasks?: BigTaskInfo[]; blocking?: BoardBlocking[];
    // The start of a part whose button was pressed (the board is empty until then), and a part that is open without the team.
    partCountdown?: string | null; waiting?: boolean; partFrom?: string | null; showCountdown?: boolean; onClockZero?: () => void;
    showDifficulty: boolean; showHints: boolean; hintChargeMode?: HintChargeMode; onRefresh: () => void; onSolved?: (challengeID: string, result: ChallengeSubmission | ModeratorSubmission) => void; banners?: ReactNode; countdown?: ReactNode;
    // The right end of the page line: the time left or that the event is over.
    clock?: ReactNode;
    // What stands instead of an open task when nothing is to be answered, and the next part's start for one who may
    // answer during the break anyway.
    scene?: ReactNode; breakUntil?: string | null;
    // For whoever may change the tasks: by module, the mark of one participants do not see yet and its actions.
    planning?: Map<string, ModuleControl>;
    order?: ModuleOrder;
}) {
    const t = useT()
    const closedLabel = t("challenges.big.closed");
    const challenges = useMemo(() => {
        const listed = finished ? read.map(item => item.Locked ? {...item, LockedNote: closedLabel} : item) : read;
        return noPoints(listed) ? listed.map(item => ({...item, NoPoints: true})) : listed;
    }, [finished, read, closedLabel]);
    // A task whose machines are not up yet stays on its tile, busy, until it can be shown.
    const [preparingID, setPreparingID] = useState<string | null>(null);
    const openingChanged = useCallback((id: string, preparing: boolean) => setPreparingID(current => preparing ? id : current === id ? null : current), []);
    const [acceptedID, setAcceptedID] = useState<string | null>(null);
    useEffect(() => {
        if (!acceptedID) return;
        const timer = window.setTimeout(() => setAcceptedID(null), 1700);
        return () => window.clearTimeout(timer);
    }, [acceptedID]);
    const [asked, setFilters] = useBoardFilters();
    const listView = view === "list";
    // The list of modules is filtered by part only: a status left in the address says nothing there.
    const filters = useMemo(() => listView ? {...asked, status: "" as const} : asked, [listView, asked]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the helpers inside read the language; t changes with it
    const built = useMemo(() => buildBigTasks(challenges, bigTasks), [t, challenges, bigTasks]);
    const tasks = byOrder(built, task => task.key, order);
    const [selectedID, selectTile] = useOpenTile(tasks, listView);
    const visible = useMemo(() => applyBoardFilters(challenges, filters, stages), [challenges, filters, stages]);
    const staged = useMemo(() => applyBoardFilters(challenges, {...filters, status: ""}, stages), [challenges, filters, stages]);
    // A module participants do not have is not opened by anyone here: it is read and tried in the panel.
    const shut = (task: {key: string} | undefined) => !!task && !!planning?.get(task.key)?.mark;
    const selected = challenges.find(item => item.EventChallengeID === selectedID && !shut(tasks.find(task => task.challenges.some(own => own.EventChallengeID === selectedID)))) ?? null;
    const toolbar = <BoardFilterBar status={!listView} filters={filters} stages={stages} hasClosed={challenges.some(item => boardStatus(item, stages) === "closed")} hasUnstaged={challenges.some(item => !item.StageID)} onChange={setFilters} />;
    const emptyMessage = nextOpensAt && (filters.status === "" || filters.status === "open") && !filters.stage
        ? t("challenges.stage.emptyBreak", {time: formatClock(nextOpensAt)})
        // A tab with nothing in it says what is missing; only the stage choice is a search that found nothing.
        : !filters.stage && filters.status ? t(`challenges.filter.none.${filters.status}`) : t("challenges.filter.empty");
    const [taskKey, openTask] = useOpenTask(tasks, listView);
    const openable = tasks.filter(task => !shut(task));
    const named = taskKey ? openable.find(task => task.key === taskKey && !task.lock) ?? null : null;
    // Whoever runs the event, looking at the page as themselves and not as someone else.
    const staff = !useParticipantPreview(eventID).active && mode === "moderators";
    // A link may name a task alone: its module opens. An event with one module has its list too, as any other.
    const linked = listView && !named && selectedID ? openable.find(task => !task.lock && task.challenges.some(item => item.EventChallengeID === selectedID)) ?? null : null;
    const current = named ?? linked;
    const listed = !!current;
    // A renamed module: the address says what the page shows.
    const place = readPlace(tasks, listView);
    const canonical = typeof window === "undefined" || place.unknown || !tasks.length || !(place.module || place.q) ? null : placeAddress(tasks, place.module, place.q);
    useEffect(() => {
        if (canonical && canonical !== window.location.pathname + window.location.search + window.location.hash) window.history.replaceState({...window.history.state, cibModule: !!place.module}, "", canonical);
    }, [canonical, place.module]);
    // The module the reader has just chosen or left: focus follows the level.
    const [arrived, setArrived] = useState<string | null>(null);
    const [left, setLeft] = useState<string | null>(null);
    const enterModule = (key: string) => { setArrived(key); setLeft(null); openTask(key); };
    const leaveModule = () => { setLeft(current?.key ?? null); setArrived(null); openTask(null); };
    // A task opened from the tiles is a window over the board, which stays where it was.
    const tile = !listed && !listView ? selected : null;
    const closeTile = () => { setPreparingID(null); selectTile(null); };
    const every = useMemo(() => new Set(challenges.map(item => item.EventChallengeID)), [challenges]);
    const shownIDs = useMemo(() => new Set(visible.map(item => item.EventChallengeID)), [visible]);
    // The tiles show single tasks: the intro of the module is one click from the open task.
    const selectedModule = tasks.find(task => task.challenges.some(item => item.EventChallengeID === selectedID));
    const openIntro = selectedModule && hasIntro(selectedModule) ? () => { setPreparingID(null); openTask(selectedModule.key); } : undefined;
    // The tile that was pressed gets the focus back when its window closes (it may have been redrawn meanwhile).
    const pressed = useRef<string | null>(null);
    const open = (challenge: OwnChallenge) => {
        pressed.current = challenge.EventChallengeID;
        setPreparingID(challenge.Infrastructure && !challenge.Lab?.LogicalClosed && !challenge.Closed && !finished ? challenge.EventChallengeID : null);
        selectTile(challenge.EventChallengeID);
    };
    const tileOpen = !!tile;
    useLayoutEffect(() => {
        if (tileOpen || !pressed.current) return;
        document.querySelector<HTMLElement>(`[data-challenge-id="${pressed.current}"]`)?.focus();
        pressed.current = null;
    }, [tileOpen]);
    // After a solved task: the next one still to do, in the order of the board.
    const all = openable.flatMap(task => task.lock ? [] : task.challenges);
    const at = all.findIndex(item => item.EventChallengeID === selectedID);
    const following = at < 0 ? undefined : [...all.slice(at + 1), ...all.slice(0, at)].find(item => !isDone(item) && !item.Locked);
    // The window names where the task stands in its module.
    const placeOf = (challenge: OwnChallenge) => {
        const home = tasks.find(task => task.challenges.some(item => item.EventChallengeID === challenge.EventChallengeID));
        return home ? t("challenges.task.place", {number: home.challenges.findIndex(item => item.EventChallengeID === challenge.EventChallengeID) + 1, total: home.challenges.length, module: home.title}) : undefined;
    };
    // The tiles stand under their modules, in the order of the list view; a module with nothing to show under the
    // filters leaves the board, one whose tasks are all solved keeps its name under «open», a closed one says what opens it.
    const unfiltered = !filters.status && !filters.stage;
    const sections = tasks.flatMap(task => {
        const mine = task.challenges.filter(item => staged.includes(item));
        const counted = task.challenges.filter(item => !isTheory(item));
        const shown = task.challenges.filter(item => visible.includes(item)).map(item => item.EventChallengeID === preparingID && item.EventChallengeID === selectedID
            ? {...item, Locked: true, LockedBusy: true, LockedNote: t("challenges.lab.starting")} : item);
        const done = filters.status === "open" && mine.length > 0 && mine.every(item => isTheory(item) || boardStatus(item, stages) === "solved");
        if (!shown.length && !done && !(task.lock && unfiltered)) return [];
        return [{
            key: task.key, name: task.title, tags: task.tags, visible: shown, over: task.over && !task.finished && !finished,
            solved: counted.filter(item => boardStatus(item, stages) === "solved").length, total: counted.length, infrastructure: task.challenges.some(item => item.Infrastructure),
            points: counted.reduce((sum, item) => sum + (isUnscored(item) || item.NoPoints ? 0 : item.Points), 0),
            earned: counted.reduce((sum, item) => sum + (isUnscored(item) || item.NoPoints || !item.SolvedAt ? 0 : item.AwardedPoints ?? item.Points), 0),
            lock: task.lock ? lockLabel(task.lock) : null,
            onIntro: !task.lock && !shut(task) && hasIntro(task) ? () => openTask(task.key) : null, control: planning?.get(task.key),
            solves: counted.reduce((sum, item) => sum + (item.SolveCount ?? 0), 0),
        }];
    });
    // A module of the event with nothing on the board yet stands among the tiles for whoever plans it.
    const bare = unfiltered ? [...planning ?? []].filter(([key]) => !tasks.some(task => task.key === key))
        .map(([key, control]) => ({key, name: control.name, visible: [], over: false, solved: 0, total: 0, infrastructure: false, points: 0, earned: 0, lock: null, onIntro: null, control, tags: undefined, solves: 0})) : [];
    const board = {sections: byOrder([...sections, ...bare], section => section.key, order), order, staff, columns: view === "columns", team: teamMode, difficulty: showDifficulty, acceptedID, onOpen: open, emptyMessage, onResetFilters: filters.stage ? () => setFilters(DEFAULT_BOARD_FILTERS) : undefined};
    const taskModal = {breakUntil, editHref: planning?.size ? modulesHref : undefined, eventID, mode, teamMode, finished, showDifficulty, showHints, hintChargeMode,
        onAccepted: (challengeID: string, result: ChallengeSubmission | ModeratorSubmission) => { setAcceptedID(challengeID); onSolved?.(challengeID, result); onRefresh(); },
        onRejected: onRefresh, onHintUnlocked: onRefresh};
    // Inside a module there are no filters. The list of modules has one only to pick a part, of several.
    const tools = challenges.length > 0 && !current && (!listView || stages.length > 1) ? toolbar : null;
    // With a state line over the board («Захід завершено», a break) the filters stand at its right: one row, not two.
    const stateRow = !!scene && !!tools && !listView && !current;
    const line = !stateRow && (tools || clock) ? <div className="event-line">{tools}{clock}</div> : null;
    const state = stateRow ? <div className="event-state-row">{scene}{tools}{clock}</div> : scene;
    // The team's own total beside the title; an event without points has none.
    const own = challenges.some(item => !item.NoPoints && !isUnscored(item) && !isTheory(item))
        ? challenges.reduce((sum, item) => sum + (!item.SolvedAt || item.NoPoints || isUnscored(item) ? 0 : item.AwardedPoints ?? item.Points), 0) : null;
    // A page to agree with or a form to fill in keeps the tasks closed: the page keeps its name and says what to do.
    const gates = challenges.length ? [] : blockingOf(blocking, BLOCKS_VIEW);
    // A module or a task this board does not have, hidden or never there: the ordinary «not found», without its name.
    if (place.unknown && challenges.length) return <Page><NotFoundScreen block title={t("content.page.missing")} body={t("content.page.missingDescription")} /></Page>;
    return <Page own={(mode === "participant" || mode === "preview") && !finished ? own : null} titled={(!!challenges.length || !!gates.length || !!planning?.size) && !current} modules={listView && !!gates.length} line={line} banners={banners} countdown={countdown}>
        {gates.length ? <BlockedPage items={gates} /> : !challenges.length && planning?.size ? <>{scene}<ModuleList tasks={[]} shown={shownIDs} filtered={false} emptyMessage={emptyMessage} onReset={() => setFilters(DEFAULT_BOARD_FILTERS)} planning={planning} order={order} staff={staff} onOpen={enterModule} /></> : !challenges.length ? scene ?? <PartWaiting solo={!teamMode} startsAt={partCountdown} from={partFrom} countdown={showCountdown} waiting={waiting} onZero={onClockZero} /> : current ? <TaskPage staff={staff} scene={scene} planning={planning} key={current.key} tasks={openable} task={current} shown={every} named={!listView} arrived={arrived === current.key} onBack={leaveModule} onModule={enterModule} stages={stages} eventFinish={eventFinish} blocking={blocking} modal={taskModal} />
        : listView ? <>{scene}<ModuleList tasks={tasks} shown={shownIDs} filtered={!unfiltered} emptyMessage={emptyMessage} onReset={() => setFilters(DEFAULT_BOARD_FILTERS)} eventFinish={eventFinish} blocking={blocking} planning={planning} order={order} staff={staff} returnTo={left} onOpen={enterModule} /></>
        : <>{state}<TilesBoard {...board} />{tile && <ChallengeModal key={tile.EventChallengeID} {...taskModal} place={placeOf(tile)} onOpeningChange={openingChanged} onIntro={openIntro} next={following ? {name: following.Snapshot.name, onOpen: () => open(following)} : null} challenge={tile} stage={stages.find(item => item.ID === tile.StageID) ?? null} onClose={closeTile} />}</>}
    </Page>;
}

function PreviewBoard({event}: {event: PublicEventInfo}) {
    const t = useT()
    const preview = useParticipantPreview(event.EventID);
    const queryClient = useQueryClient();
    const board = useQuery({queryKey: previewBoardKey(event.EventID), queryFn: () => getPreviewBoard(event.EventID), retry: false, refetchInterval: 10000});
    // What the event closes until a page is agreed with is closed in the demonstration too.
    const blocking = useDemoBlocking(event.EventID);
    useRefreshFailedToast(board.isError && !!board.data, board.errorUpdatedAt);
    if (!board.data) return <Page>{board.isPending ? <EventLoading label={t("challenges.loading")} /> : <EventLoadError message={t("challenges.loadFailed.title")} error={board.error} onRetry={() => void board.refetch()} />}</Page>;
    // A dynamic task has no addresses until its lab runs: while “Show tasks” launches the labs its card shows the loader
    // and does not open. With no run once the launch is over (failed, ended) it opens, so the task's own start button can retry.
    const launching = preview.infraBusy === "starting";
    const challenges = board.data.Challenges.map(task => launching && task.PreviewDynamic && !task.PreviewRunID && task.PreviewCanStart === true
        ? {...task, Locked: true, LockedNote: t("challenges.preview.startingInfra"), LockedBusy: true}
        : task);
    // Laid out as participants of this event have the tasks: a list of modules, tiles or columns.
    return <Board view={preview.config?.BoardView ?? "list"} eventID={event.EventID} mode="preview" bigTasks={board.data.BigTasks} challenges={blockingOf(blocking, BLOCKS_VIEW).length ? [] : challenges} teamMode={event.Participation === 1} finished={false} blocking={blocking}
            showDifficulty={preview.config?.ShowDifficulty ?? true} showHints hintChargeMode={preview.config?.HintChargeMode}
            onRefresh={() => void board.refetch()}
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
    // Asked only of who may be on the staff: an applicant is not asked for in the manage API.
    const access = useManageAccess(event.EventID);
    const board = useQuery({queryKey: ["event-moderators-board", event.EventID], queryFn: async ({signal}) => {
        const response = await getModeratorsBoard(event.EventID);
        signal.throwIfAborted();
        return reconcileChallenges(queryClient, "moderators", event.EventID, response);
    }, select: data => preview.active ? data.filter(item => item.BoardPublished !== false) : data, enabled: !!access.data?.CanManage, retry: false, refetchInterval: 30000});
    useRefreshFailedToast(board.isError && !!board.data, board.errorUpdatedAt);
    // The staff read the same quiet lines as the participants.
    const breakUntil = useBreakUntil(event.EventID, {participant: false, staff: !!access.data?.CanManage, started: eventStarted(event)});
    const config = useQuery({queryKey: ["event-management-config", event.EventID], queryFn: () => getManageConfig(event.EventID), enabled: !!access.data?.CanManage, retry: false, refetchOnWindowFocus: false});
    // «View as» shows the page as participants have it: no planning there. A backend without keys decides by CanManage.
    const mayPlan = !preview.active && !!access.data?.CanManage && (access.data.Keys?.includes("event.tasks.update") ?? true);
    const solvedModules = new Set((board.data ?? []).filter(item => (item.SolveCount ?? 0) > 0 || !!item.SolvedAt).map(item => item.EventExerciseID ?? ""));
    const planning = useModulePlanning(event, mayPlan, solvedModules);
    if (access.pending) return <EventLoading label={t("challenges.loading")} />;
    // Staff without the manage right cannot register for their own event either: no “Join” for them.
    if (access.data && !access.data.CanManage) return <Page><EmptyState picture="cards" message={t("challenges.viewerOnly")} /></Page>;
    if (!access.data?.CanManage) return <Page><NotParticipant eventID={event.EventID} message={t("challenges.participantsOnly")} action={t("challenges.join")} /></Page>;
    if (!board.data) {
        return <Page>{board.isPending
            ? <EventLoading label={t("challenges.loading")} />
            : <EventLoadError message={t("challenges.moderators.unavailableTitle")} error={board.error} onRetry={() => void board.refetch()} />}</Page>;
    }
    // Before the start with no module in the event, the staff read what a participant reads: when it begins.
    if (planning.pending) return <Page><EventLoading label={t("challenges.loading")} /></Page>;
    if (!board.data.length && !preview.active && !eventStarted(event) && !planning.modules.size) return <Page><WaitingPage event={event} /></Page>;
    return <EventVpnProvider eventID={event.EventID} eventTag={event.Tag} enabled={access.data.InfrastructureAllowed && board.data.some(item => item.Infrastructure)} moderators>
        {planning.dialogs}
        <Board planning={planning.modules} order={planning.order} breakUntil={breakUntil} countdown={breakUntil && (config.data?.BoardView ?? "list") !== "list" ? <div className="event-challenges__timers"><BreakMark until={breakUntil} /></div> : null} eventID={event.EventID} mode="moderators" view={config.data?.BoardView ?? "list"} challenges={board.data} teamMode={event.Participation === 1} finished={finished} showDifficulty={preview.config?.ShowDifficulty ?? true} showHints hintChargeMode={preview.config?.HintChargeMode}
            onRefresh={() => void board.refetch()}
            onSolved={(id, result) => applyModeratorSubmission(queryClient, event.EventID, id, result, new Date().toISOString())} />
    </EventVpnProvider>;
}

// The tasks wait for an agreement or a form: the page keeps its name and says what to do. Whether that changed
// meanwhile is asked of the participation, never of the board.
function ClosedPage({items, list}: {items: BoardBlocking[]; list: boolean}) {
    const queryClient = useQueryClient();
    useEffect(() => {
        const timer = setInterval(() => void queryClient.invalidateQueries({queryKey: ["event-participant-info"]}), CLOSED_POLL_MS);
        return () => clearInterval(timer);
    }, [queryClient]);
    return <Page titled modules={list}><BlockedPage items={items} /></Page>;
}

// A team event and a person without one: no tasks to speak of, and the way to where one gets a team.
// Once the rosters closed with the start there is no team to go and get: the scene says who can still add the person.
function NoTeamPage({eventID}: {eventID: string}) {
    const t = useT()
    const participation = useParticipation(eventID);
    const frozen = participation.data?.RosterReason === "roster_frozen_at_start";
    return <Page>{frozen
        ? <NoTeamScene note={t("participation.noTeam.frozenAtStart")} />
        : <StateScene kind="noTeam" title={t("states.noTeam.title")}><Link className="ib-btn ib-btn--primary" href="/team">{t("states.noTeam.action")}</Link></StateScene>}</Page>;
}

// The planning of the modules over the board of an organiser who plays: what is not shown yet stands grey, with its
// actions, as on the page of the staff.
function Planned({event, solved, children}: {event: PublicEventInfo; solved: ReadonlySet<string>; children: (planning: ReturnType<typeof useModulePlanning>) => ReactNode}) {
    const planning = useModulePlanning(event, true, solved);
    return <>{planning.dialogs}{children(planning)}</>;
}

export function ChallengesBoard() {
    const t = useT()
    const queryClient = useQueryClient();
    const participant = useParticipantContext();
    const guestEvent = useGuestEvent();
    const privateEvent = usePrivateEvent();
    const event = participant?.event ?? guestEvent ?? privateEvent;
    const preview = useParticipantPreview(event?.EventID);
    // An organiser who plays in the organisers' team keeps the planning of the modules.
    const staffPlays = !!participant?.participantInfo?.Staff && !preview.active;
    const manage = useManageAccess(event?.EventID, staffPlays);
    const mayPlan = staffPlays && !!manage.data?.CanManage && (manage.data.Keys?.includes("event.tasks.update") ?? true);
    const {due, finished} = useClock(event);
    const mayAsk = useSpreadStart(!!event && !due, due);
    // Known before anything of the tasks is asked: a closed board is never requested, an unknown one never drawn.
    const gate = useTasksGate(event?.EventID);
    const info = participant?.participantInfo;
    const ownTeam = participant?.ownTeam ?? null;
    const teamMode = event?.Participation === 1;
    const admitted = ownTeam ? ownTeam.Admitted !== false : false;
    const [spread] = useState(() => 0.8 + 0.4 * Math.random());
    const teamParticipation = useParticipation(event?.EventID, !preview.active && !!participant && !!ownTeam && !ownTeam.Formed);
    const needsConfirmation = teamParticipation.data?.TeamNeedsConfirmation === true;
    const signalled = useParticipantLive(event?.EventID, !preview.active && !!participant && !!ownTeam && admitted);
    const challenges = useQuery({
        queryKey: ["event-own-challenges", event?.EventID],
        queryFn: async ({signal}) => {
            const response = await getOwnBoard(event!.EventID);
            signal.throwIfAborted();
            return reconcileBoard(queryClient, "participant", event!.EventID, response);
        },
        enabled: !preview.active && gate.open && !!participant && !!event && mayAsk && !!ownTeam && admitted && !!ownTeam.Formed,
        retry: false,
        // With the signals open a board with its tasks is read when one says so; an empty or blocked one still asks.
        refetchInterval: query => spread * (notOpen(query.state.error) ? closedBoardPollMs(event ? Date.parse(event.StartTime) - Date.now() : 0)
            : signalled && !!query.state.data?.Challenges.length && !query.state.data.Blocking?.length ? safetyPollMs : boardPollMs(query.state.data, event ? Date.now() - Date.parse(event.StartTime) : 0, !!event?.FinishTime && Date.parse(event.FinishTime) < Date.now())),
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

    // The server refused the board: something holds the tasks that was not known yet. The participation says what.
    const refused = challenges.error instanceof ParticipantChallengeError && challenges.error.code === ApiErrorCode.TasksClosed;
    useEffect(() => {
        if (refused) void queryClient.invalidateQueries({queryKey: ["event-participant-info"]});
    }, [refused, queryClient, challenges.errorUpdatedAt]);
    useRefreshFailedToast(challenges.isError && !closed && !refused && !!challenges.data, challenges.errorUpdatedAt);
    if (!event) return <EventLoading label={t("challenges.loading")} />;
    if (preview.active) {
        if (preview.state!.status === 1 || preview.state!.status === 3) return <Page><ApplicationState status={preview.state!.status} /></Page>;
        if (preview.state!.status !== 2) return <Page><EmptyState picture="cards" message={t("challenges.participantsOnly")} action={<Link className="ib-btn ib-btn--primary" href="/join">{t("challenges.join")}</Link>} /></Page>;
        if (teamMode && !preview.state!.team) return <NoTeamPage eventID={event.EventID} />;
        if (gate.pending) return <Page><EventLoading label={t("challenges.loading")} /></Page>;
        if (gate.closed) return <ClosedPage items={gate.items} list={(preview.config?.BoardView ?? "list") === "list"} />;
        return <PreviewBoard event={event} />;
    }
    if (!participant) return <ModeratorsBoard event={event} finished={finished} />;

    // After the finish the page says it itself.
    const line = null;
    // Without a team there are no tasks to speak of: the page says so and leads to where one acts.
    if (teamMode && !ownTeam) return <NoTeamPage eventID={event.EventID} />;
    if (!ownTeam) return <Page><EmptyState picture="cards" message={t("challenges.preparing")} /></Page>;
    if (!admitted) {
        const missing = missingMembers(ownTeam.MemberCount, ownTeam.MinTeamSize ?? info?.MinTeamSize);
        const exceeded = exceededMaximum(ownTeam.MemberCount, ownTeam.MaxTeamSize ?? info?.MaxTeamSize);
        const title = exceeded ? t("team.notAdmitted.over", {count: ownTeam.MemberCount, limit: exceeded})
            : missing > 0 ? tPlural("team.notAdmitted.missing", missing) : t("team.notAdmitted.title");
        return <Page banners={<EventBanner tone="warning" title={title} message={t("challenges.notAdmitted.message")} action={<Link className="ib-btn ib-btn--sm" href="/profile">{t("challenges.myParticipation")}</Link>} />} />;
    }
    const countdown = <div className="event-challenges__timers">
        {board && <StageTimers board={board} offset={offset} onZero={refetchAtZero} />}
    </div>;
    // Before the start the organisers who plan see the modules as the staff do.
    if (!started) return mayPlan ? <ModeratorsBoard event={event} finished={finished} /> : <Page><WaitingPage event={event} /></Page>;
    // A late-join team waits for its captain: the captain is asked to confirm, the members told to wait. Where
    // the start forms every team nothing about confirmation is shown.
    // Until the participation rules are known, the crest loader holds the block: no "preparing" state that swaps.
    if (!ownTeam.Formed && teamParticipation.isPending) return <Page countdown={countdown}><EventLoading label={t("challenges.loading")} /></Page>;
    if (!ownTeam.Formed) return needsConfirmation
        ? <Page banners={<TeamConfirmPrompt eventID={event.EventID} />} countdown={countdown} />
        : <Page countdown={countdown}><EmptyState picture="cards" message={t("challenges.preparing")} /></Page>;
    if (gate.closed) return <ClosedPage items={gate.items} list={(info?.BoardView ?? "list") === "list"} />;
    if (refused) return <Page countdown={countdown}><EventLoading label={t("challenges.loading")} /></Page>;
    // Not open for the server although the event reads as started: keep waiting; after the finish there is nothing to read.
    if (closed) return finished ? <Page><FinishScene event={event} /></Page> : <Page><WaitingPage event={event} /></Page>;
    if (!board) {
        return <Page line={line} countdown={countdown}>{challenges.isPending
            ? <EventLoading label={t("challenges.loading")} />
            : <EventLoadError message={t("challenges.loadFailed.title")} error={challenges.error} onRetry={() => void challenges.refetch()} />}</Page>;
    }

    // Outside every part: a break while another one is to come, otherwise the last part is simply closed.
    const outside = !finished && !board.Waiting && !board.CurrentStage && board.Stages.length > 0;
    const between = outside && (!!board.NextOpensAt || !!board.NextPartPending);
    const closedAt = board.Stages.flatMap(item => item.State === "closed" && item.ClosesAt ? [item.ClosesAt] : []).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null;
    const breakUntil = between ? board.NextOpensAt : null;
    const own = (planning?: ReturnType<typeof useModulePlanning>) => <Board planning={planning?.modules} order={planning?.order} eventID={event.EventID} mode="participant" challenges={board.Challenges} stages={board.Stages} nextOpensAt={board.NextOpensAt} teamMode={teamMode} finished={finished}
        showDifficulty={info?.ShowDifficulty ?? true} showHints hintChargeMode={info?.HintChargeMode}
        view={info?.BoardView ?? "list"} eventFinish={event.FinishTime} bigTasks={board.BigTasks} blocking={board.Blocking} partCountdown={board.Countdown?.StartsAt ?? null} waiting={board.Waiting}
        onRefresh={() => void challenges.refetch()} onClockZero={refetchAtZero} banners={ownTeam.Notice ? <TeamNotice notice={ownTeam.Notice} /> : undefined}
        partFrom={closedAt ?? event.StartTime} showCountdown={event.ShowStartCountdown}
        countdown={outside || !board.Challenges.length ? null : countdown}
        scene={finished ? <FinishScene event={event} /> : between ? <BreakScene from={closedAt} until={breakUntil} countdown={event.ShowStartCountdown} onZero={refetchAtZero} />
            : outside && !board.Countdown ? <StateScene kind="closed" title={t("challenges.modal.stageClosedShort")} /> : undefined}
        onSolved={(id, result) => applySubmission(queryClient, event.EventID, id, result, new Date().toISOString())} />;
    const solved = new Set(board.Challenges.filter(item => !!item.SolvedAt).map(item => item.EventExerciseID ?? ""));
    return mayPlan ? <Planned event={event} solved={solved}>{own}</Planned> : own();
}

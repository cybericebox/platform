"use client";

import { useT } from "@/i18n/useT"
import {tPlural} from "@/i18n/t";
import {useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode} from "react";
import {ArrowLeft, BookOpen, ChevronLeft, ChevronsLeft, ChevronsRight, Lock} from "lucide-react";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventTooltip} from "@/components/ui/EventTooltip";
import type {BoardBlocking, BoardStage, OwnChallenge} from "@/api/participantChallenges";
import {useAddress} from "@/utils/useAddressSearch";
import {INTRO, leaveToModule, namesScreen, readPlace, writePlace} from "./boardAddress";
import {ChallengeModal} from "./ChallengeModal";
import {isDone, isTheory, isUnscored} from "./challengeBoardModel";
import {hasIntro, moduleTime, ownEnd, type BigTask} from "./bigTaskModel";
import {ModuleIntro, type TaskModalProps} from "./ModuleIntro";
import {useSecond} from "./useSecond";
import type {ModuleControl} from "./modulePlanning";

// The folded list stays folded from task to task while the page is open.
let listFolded = false;

// Folded, a row is only its number: the tooltip says which task it is and how it stands.
function Tipped({tip, children}: {tip: string; children: ReactElement}) {
    return tip ? <EventTooltip content={tip} silent placement="right" className="event-task__tip">{() => children}</EventTooltip> : children;
}

// One module of the list view: its tasks on the left, the open one on the right with the same parts as the task window.
// No other module is on the screen. On a phone one of the two shows. `shown` is what the filters leave.
export function TaskPage({staff = false, tasks, task, shown, stages, modal, eventFinish = null, named = false, arrived = false, onBack, onModule, scene, planning}: {
    tasks: BigTask[]; task: BigTask; shown: ReadonlySet<string>; stages: BoardStage[]; modal: TaskModalProps; eventFinish?: string | null; blocking?: BoardBlocking[];
    // A phone opens on the module's first screen instead of its list of tasks (opened from a tile).
    named?: boolean;
    // The reader has just chosen the module: focus and the screen reader go to its name.
    arrived?: boolean;
    // The way back to the modules; none when the event has one module only.
    onBack?: () => void; onModule: (key: string) => void;
    // What the page says when nothing is to be answered (a break, the finish): no task opens by itself then.
    scene?: ReactNode;
    planning?: Map<string, ModuleControl>;
    // Whoever runs the event: what the module holds, no progress of their own.
    staff?: boolean;
}) {
    const t = useT()
    const first = task.challenges.find(item => !isDone(item) && !item.Locked) ?? task.challenges[0];
    // The address names the task or the first screen of the module; it is kept there for a reload.
    const [chosen, setChosen] = useState<string | null>(() => {
        const wanted = readPlace(tasks, true).q;
        if (wanted === INTRO && hasIntro(task)) return INTRO;
        if (wanted && task.challenges.some(item => item.EventChallengeID === wanted)) return wanted;
        // A module opens on its intro. The choice is made once: a background refresh does not move the reader.
        return hasIntro(task) ? INTRO : null;
    });
    const [picked, setPicked] = useState(namesScreen);
    const quiet = !!scene && !picked;
    const intro = !quiet && hasIntro(task) && chosen === INTRO;
    // A phone shows the list or the task, as the address says, so «back» of the browser steps between them.
    const address = useAddress();
    // The arrow to the list keeps the task it came from marked; the browser's own steps show what their address names.
    const [keep, setKeep] = useState(false);
    const [pane, setPane] = useState<"list" | "question">(() => named || namesScreen() ? "question" : "list");
    const [seen, setSeen] = useState(address);
    if (seen !== address) {
        setSeen(address);
        setPane(namesScreen() ? "question" : "list");
        const stay = keep;
        setKeep(false);
        // «Back» and «forward» walk the tasks that were looked at.
        const wanted = readPlace(tasks, true);
        if (wanted.module === task.key && !stay) setChosen(wanted.q ?? (hasIntro(task) ? INTRO : null));
    }
    const [folded, setFolded] = useState(listFolded);
    const fold = () => { listFolded = !folded; setFolded(!folded); };
    const bodyRef = useRef<HTMLDivElement>(null);
    const titleRef = useRef<HTMLHeadingElement>(null);
    const rowRefs = useRef(new Map<string, HTMLButtonElement>());
    useEffect(() => {
        if (arrived) titleRef.current?.focus();
    }, [arrived]);
    const current: OwnChallenge | undefined = intro || quiet ? undefined : task.challenges.find(item => item.EventChallengeID === chosen) ?? first;
    const choose = (id: string) => {
        setChosen(id);
        setPicked(true);
        setPane("question");
        writePlace(tasks, task.key, id, readPlace(tasks, true).q === id ? "replace" : "push");
        // The task took the page: the screen reader starts at its heading.
        requestAnimationFrame(() => bodyRef.current?.querySelector<HTMLElement>(".ib-cmodal__title")?.focus());
    };
    // Back from the task to the list (on a phone): focus stands on the task we came from.
    const showList = () => {
        setPane("list");
        setKeep(true);
        leaveToModule(tasks, task.key);
        requestAnimationFrame(() => rowRefs.current.get(current?.EventChallengeID ?? INTRO)?.focus());
    };
    // Each row of the list is kept by its ID, so the focus can come back to it.
    const row = useCallback((node: HTMLButtonElement | null) => {
        const id = node?.dataset.row;
        if (!node || !id) return;
        rowRefs.current.set(id, node);
        return () => {rowRefs.current.delete(id);};
    }, []);

    // After a solved task: the next one still to do in this module; then the next module that has one.
    const toDo = (item: OwnChallenge) => !isDone(item) && !item.Locked;
    const at = task.challenges.findIndex(item => item.EventChallengeID === current?.EventChallengeID);
    const following = at < 0 ? undefined : [...task.challenges.slice(at + 1), ...task.challenges.slice(0, at)].find(toDo);
    const here = tasks.findIndex(module => module.key === task.key);
    const after = [...tasks.slice(here + 1), ...tasks.slice(0, here)].find(module => !module.lock && module.challenges.some(toDo));
    const next = at < 0 ? null
        : following ? {name: following.Snapshot.name, onOpen: () => choose(following.EventChallengeID)}
        : after ? {name: after.title, label: t("challenges.task.nextModule"), onOpen: () => onModule(after.key)}
        : onBack ? {name: "", label: t("challenges.list.toModules"), onOpen: onBack} : null;

    const now = useSecond(ownEnd(task, eventFinish) !== null);
    const time = moduleTime(task, eventFinish, now);
    const control = planning?.get(task.key);
    const rows = task.challenges.filter(item => shown.has(item.EventChallengeID));
    // Counted as on the board: theory is read, not solved.
    const counted = task.challenges.filter(item => !isTheory(item));
    const solvedCount = counted.filter(isDone).length;
    const scored = counted.filter(item => !isUnscored(item) && !item.NoPoints);
    const points = scored.reduce((sum, item) => sum + item.Points, 0);
    const earned = scored.reduce((sum, item) => sum + (item.SolvedAt ? item.AwardedPoints ?? item.Points : 0), 0);
    return <div className="event-task" data-pane={quiet ? "list" : pane} data-scene={quiet || undefined} data-folded={folded || undefined}>
        {/* The head of the module: the way back, its name and how far the team is in it. */}
        <header className={`event-task__bar${control?.mark ? " is-planned" : ""}`}>
            {onBack && <button type="button" className="event-task__back" onClick={onBack}><ArrowLeft aria-hidden="true" /><span>{t("challenges.title")}</span></button>}
            <h2 ref={titleRef} tabIndex={-1}>{task.title}</h2>
            {control?.mark && <span className="event-task__plan">{control.mark}</span>}
            {time && <span className="event-task__note">{time}</span>}
            {counted.length > 0 && <span className="event-task__facts ib-num">
                <span>{staff ? tPlural("challenges.modules.taskCount", counted.length) : tPlural("challenges.modules.solved", counted.length, {done: solvedCount})}</span>
                {points > 0 && <b>{staff ? tPlural("challenges.modules.pointCount", points) : tPlural("challenges.modules.points", points, {earned})}</b>}
            </span>}
            {control?.menu}
            {!staff && <span className="event-task__meter" aria-hidden="true"><span style={{width: `${counted.length ? Math.round(solvedCount / counted.length * 100) : 0}%`}} /></span>}
        </header>
        <nav className="event-task__list" aria-label={t("challenges.title")}>
            <section className={`event-task__module${control?.mark ? " is-planned" : ""}`} aria-label={task.title}>
                {hasIntro(task) && <Tipped tip={folded ? t("challenges.intro.title") : ""}><button type="button" className="event-task__row is-intro" ref={row} data-row={INTRO} aria-current={intro ? "true" : undefined} onClick={() => choose(INTRO)}>
                    <BookOpen className="event-task__legend" aria-hidden="true" /><span className="event-task__name">{t("challenges.intro.title")}</span>
                </button></Tipped>}
                {rows.length === 0 && <EmptyState kind="task" search compact message={t("challenges.filter.empty")} />}
                <ol>{rows.map(item => {
                    const theory = isTheory(item);
                    const solved = isDone(item);
                    const wrong = !solved && item.LastAnswer?.Correct === false;
                    // Said in words too: the colour alone says nothing to a screen reader.
                    const state = solved ? t(theory ? "challenges.theory.done" : isUnscored(item) ? "challenges.modal.completed" : "challenges.modal.solved") : item.Locked ? t("challenges.big.closed") : wrong ? t("challenges.task.answerWrong") : "";
                    return <li key={item.EventChallengeID}>
                        <Tipped tip={folded ? `${item.Snapshot.name} · ${state || t("challenges.task.untouched")}` : ""}><button type="button" className={`event-task__row${solved ? " is-solved" : wrong ? " is-wrong" : ""}`} ref={row} data-row={item.EventChallengeID} aria-current={item.EventChallengeID === current?.EventChallengeID ? "true" : undefined} disabled={item.Locked} onClick={() => choose(item.EventChallengeID)}>
                            {item.Locked ? <Lock className="event-task__locked" aria-hidden="true" /> : <span className="event-task__num ib-num" aria-hidden="true">{task.challenges.indexOf(item) + 1}</span>}
                            <span className="event-task__name">{item.Snapshot.name}</span>
                            <span className="ib-sr">{state}</span>
                            {theory ? <span className="event-task__pts"><BookOpen className="event-task__book" role="img" aria-label={t("challenges.theory.label")} /></span> : isUnscored(item) || item.NoPoints ? <span className="event-task__pts" /> : <span className="event-task__pts ib-num">{item.Points}</span>}
                        </button></Tipped>
                    </li>;
                })}</ol>
            </section>
            {/* The list folds from its own foot; folded, the button stays where it was. */}
            <div className="event-task__fold-row">
                {/* Open, the row says what it does; folded, only the arrow stands and its name is in the tooltip. */}
                <EventTooltip content={t("challenges.list.unfoldWord")} off={!folded} silent>{() => <button type="button" className="event-task__fold" aria-expanded={!folded} aria-label={t(folded ? "challenges.list.unfoldWord" : "challenges.list.foldWord")} onClick={fold}>
                    {folded ? <ChevronsRight aria-hidden="true" /> : <><ChevronsLeft aria-hidden="true" /><span>{t("challenges.list.foldWord")}</span></>}
                </button>}</EventTooltip>
            </div>
        </nav>
        <div className="event-task__body" ref={bodyRef}>
            <button type="button" className="event-task__list-btn" onClick={showList}><ChevronLeft aria-hidden="true" /><span>{t("challenges.list.expand")}</span></button>
            {quiet && scene}
            {intro && <ModuleIntro task={task} stages={stages} modal={modal} />}
            {current && <ChallengeModal key={current.EventChallengeID} {...modal} next={next} number={at + 1} panel challenge={current} stage={stages.find(item => item.ID === current.StageID) ?? null} onClose={() => undefined} />}
        </div>
    </div>;
}

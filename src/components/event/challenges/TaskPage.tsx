"use client";

import { useT } from "@/i18n/useT"
import {useRef, useState} from "react";
import {BookOpen, Check, ChevronLeft} from "lucide-react";
import type {BoardStage, OwnChallenge} from "@/api/participantChallenges";
import {ChallengeModal} from "./ChallengeModal";
import {isDone, isTheory, isUnscored} from "./challengeBoardModel";
import {hasIntro, type BigTask} from "./bigTaskModel";
import {ModuleIntro, type TaskModalProps} from "./ModuleIntro";

// The row of the module's intro in the list and in the address (?q=intro); no task has this id.
const INTRO = "intro";

// A big task is an exercise, a question is its task. Left: the questions with their points and a check when solved;
// right: the open question (text, files, hints, the answer field, the machines). On a phone one of the two shows.
export function TaskPage({task, stages, modal, onBack}: {task: BigTask; stages: BoardStage[]; modal: TaskModalProps; onBack: () => void}) {
    const t = useT()
    const first = task.challenges.find(item => !isDone(item) && !item.Locked) ?? task.challenges[0];
    // A task page opened by a link may name its question (?q=…); the choice is kept there for a reload.
    const [chosen, setChosen] = useState<string | null>(() => {
        const wanted = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("q");
        if (wanted && task.challenges.some(item => item.EventChallengeID === wanted)) return wanted;
        // A module opens on its intro. The choice is made once: a background refresh does not move the reader.
        return hasIntro(task) ? INTRO : null;
    });
    const withIntro = hasIntro(task);
    const intro = withIntro && chosen === INTRO;
    const [pane, setPane] = useState<"list" | "question">("question");
    const bodyRef = useRef<HTMLDivElement>(null);
    const rowRefs = useRef(new Map<string, HTMLButtonElement>());
    const current: OwnChallenge | undefined = intro ? undefined : task.challenges.find(item => item.EventChallengeID === chosen) ?? first;
    const choose = (id: string) => {
        setChosen(id);
        setPane("question");
        // The question took the page: the screen reader starts at its heading.
        requestAnimationFrame(() => bodyRef.current?.querySelector<HTMLElement>(".ib-cmodal__title")?.focus());
        const params = new URLSearchParams(window.location.search);
        params.set("q", id);
        window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params}${window.location.hash}`);
    };
    // Back from the question to the list (on a phone): focus stands on the question we came from.
    const showList = () => {
        setPane("list");
        requestAnimationFrame(() => rowRefs.current.get(current?.EventChallengeID ?? INTRO)?.focus());
    };
    return <div className="event-task" data-pane={pane}>
        <nav className="event-task__list" aria-label={task.title}>
            <button type="button" className="event-task__back" onClick={onBack}><ChevronLeft aria-hidden="true" /><span>{task.title}</span></button>
            {withIntro && <button type="button" className="event-task__row is-intro" ref={node => {if (node) rowRefs.current.set(INTRO, node); else rowRefs.current.delete(INTRO);}} aria-current={intro ? "true" : undefined} onClick={() => choose(INTRO)}>
                <span aria-hidden="true" /><span className="event-task__name">{t("challenges.intro.title")}</span>
            </button>}
            <ol>{task.challenges.map((item, index) => {
                const theory = isTheory(item);
                const solved = isDone(item);
                return <li key={item.EventChallengeID}>
                    <button type="button" className="event-task__row" ref={node => {if (node) rowRefs.current.set(item.EventChallengeID, node); else rowRefs.current.delete(item.EventChallengeID);}} aria-current={item.EventChallengeID === current?.EventChallengeID ? "true" : undefined} disabled={item.Locked} onClick={() => choose(item.EventChallengeID)}>
                        <span className="event-task__idx ib-num">{index + 1}</span>
                        <span className="event-task__name">{item.Snapshot.name}</span>
                        {solved ? <Check className="event-task__ok" aria-hidden="true" /> : <span aria-hidden="true" />}
                        <span className="ib-sr">{solved ? t(theory ? "challenges.theory.done" : isUnscored(item) ? "challenges.modal.completed" : "challenges.modal.solved") : item.Locked ? t("challenges.big.closed") : ""}</span>
                        {theory ? <span className="event-task__pts"><BookOpen className="event-task__book" role="img" aria-label={t("challenges.theory.label")} /></span> : isUnscored(item) ? <span className="event-task__pts">{t("challenges.points.none")}</span> : <span className="event-task__pts ib-num">{item.Points}</span>}
                    </button>
                </li>;
            })}</ol>
        </nav>
        <div className="event-task__body" ref={bodyRef}>
            <button type="button" className="event-task__list-btn" onClick={showList}><ChevronLeft aria-hidden="true" /><span>{task.title}</span></button>
            {intro && <ModuleIntro task={task} stages={stages} modal={modal} onStart={() => {if (first) choose(first.EventChallengeID);}} />}
            {current && <ChallengeModal {...modal} inline challenge={current} stage={stages.find(item => item.ID === current.StageID) ?? null} onClose={() => undefined} />}
        </div>
    </div>;
}

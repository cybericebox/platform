"use client";

import {useRef, useState, type ComponentProps} from "react";
import {BookOpen, Check, ChevronLeft} from "lucide-react";
import type {BoardStage, OwnChallenge} from "@/api/participantChallenges";
import {t} from "@/i18n/t";
import {ChallengeModal} from "./ChallengeModal";
import {isDone, isTheory, isUnscored} from "./challengeBoardModel";
import type {BigTask} from "./bigTaskModel";

type ModalProps = Omit<ComponentProps<typeof ChallengeModal>, "challenge" | "stage" | "inline" | "onClose" | "onOpeningChange">;

// A big task is an exercise, a question is its task. Left: the questions with their points and a check when solved;
// right: the open question (text, files, hints, the answer field, the machines). On a phone one of the two shows.
export function TaskPage({task, stages, modal, onBack}: {task: BigTask; stages: BoardStage[]; modal: ModalProps; onBack: () => void}) {
    const first = task.challenges.find(item => !isDone(item) && !item.Locked) ?? task.challenges[0];
    // A task page opened by a link may name its question (?q=…); the choice is kept there for a reload.
    const [chosen, setChosen] = useState<string | null>(() => {
        const wanted = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("q");
        return wanted && task.challenges.some(item => item.EventChallengeID === wanted) ? wanted : null;
    });
    const [pane, setPane] = useState<"list" | "question">("question");
    const bodyRef = useRef<HTMLDivElement>(null);
    const rowRefs = useRef(new Map<string, HTMLButtonElement>());
    const current: OwnChallenge | undefined = task.challenges.find(item => item.EventChallengeID === chosen) ?? first;
    const choose = (item: OwnChallenge) => {
        setChosen(item.EventChallengeID);
        setPane("question");
        // The question took the page: the screen reader starts at its heading.
        requestAnimationFrame(() => bodyRef.current?.querySelector<HTMLElement>(".ib-cmodal__title")?.focus());
        const params = new URLSearchParams(window.location.search);
        params.set("q", item.EventChallengeID);
        window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params}${window.location.hash}`);
    };
    // Back from the question to the list (on a phone): focus stands on the question we came from.
    const showList = () => {
        setPane("list");
        requestAnimationFrame(() => current && rowRefs.current.get(current.EventChallengeID)?.focus());
    };
    return <div className="event-task" data-pane={pane}>
        <nav className="event-task__list" aria-label={task.title}>
            <button type="button" className="event-task__back" onClick={onBack}><ChevronLeft aria-hidden="true" /><span>{task.title}</span></button>
            <ol>{task.challenges.map((item, index) => {
                const theory = isTheory(item);
                const solved = isDone(item);
                return <li key={item.EventChallengeID}>
                    <button type="button" className="event-task__row" ref={node => {if (node) rowRefs.current.set(item.EventChallengeID, node); else rowRefs.current.delete(item.EventChallengeID);}} aria-current={item.EventChallengeID === current?.EventChallengeID ? "true" : undefined} disabled={item.Locked} onClick={() => choose(item)}>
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
            {current && <ChallengeModal {...modal} inline challenge={current} stage={stages.find(item => item.ID === current.StageID) ?? null} onClose={() => undefined} />}
        </div>
    </div>;
}

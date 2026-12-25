"use client";

import { useT } from "@/i18n/useT"
import {Check, Lock} from "lucide-react";
import {blockingOf, BLOCKS_VIEW, type BoardBlocking} from "@/api/participantChallenges";
import {BlockedLines} from "./BlockedPage";
import {ModuleCover} from "@/components/event/ModuleCover";
import {closingLabel, lockLabel, storyLine, type BigTask} from "./bigTaskModel";

// The list of big tasks: a cover, the name with its completion in per cent, the story, a plain progress bar; on the
// right the closing time (only when it differs from the event's), «Finished» (all solved, or its time is over), or, for a closed task, what opens it.
export function BigTaskList({tasks, eventFinish, onOpen, blocking = []}: {tasks: BigTask[]; eventFinish: string | null; onOpen: (task: BigTask) => void; blocking?: BoardBlocking[]}) {
    return <ul className="event-bigtasks">{tasks.map(task => <li key={task.key}><BigTaskRow task={task} eventFinish={eventFinish} onOpen={onOpen} blocking={blocking} /></li>)}</ul>;
}

function BigTaskRow({task, eventFinish, onOpen, blocking}: {task: BigTask; eventFinish: string | null; onOpen: (task: BigTask) => void; blocking: BoardBlocking[]}) {
    const t = useT()
    const story = storyLine(task);
    const closing = task.lock || task.over ? "" : closingLabel(task, eventFinish);
    const body = <>
        <span className="event-bigtask__cover" aria-hidden="true">{task.coverURL
            // The cover is a picture of the organizer's: its size is fixed by the box, not by the file.
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={task.coverURL} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <ModuleCover cover={task.cover} title={task.title} />}</span>
        <span className="event-bigtask__main">
            <span className="event-bigtask__head"><h2>{task.title}</h2></span>
            {story && <span className="event-bigtask__story">{story}</span>}
            {!task.lock && <span className="event-bigtask__prog"><span className="event-bigtask__bar" role="progressbar" aria-label={task.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={task.percent} aria-valuetext={`${task.percent}%`}><span style={{width: `${task.percent}%`}} /></span>{!task.finished && task.percent > 0 && <span className="event-bigtask__pct">{task.percent}%</span>}</span>}
        </span>
        <span className="event-bigtask__side">
            {task.lock && <span className="event-bigtask__lock"><Lock className="ib-icon" aria-hidden="true" />{task.lock.kind === "confirmation" && blockingOf(blocking, BLOCKS_VIEW).length ? <BlockedLines items={blockingOf(blocking, BLOCKS_VIEW).slice(0, 1)} className="event-bigtask__blocked" /> : lockLabel(task.lock) || <span className="ib-sr">{t("challenges.big.closed")}</span>}</span>}
            {!task.lock && task.finished && <span className="event-bigtask__done"><Check className="ib-icon" aria-hidden="true" />{t("challenges.big.finished")}</span>}
            {!task.lock && !task.finished && task.over && <span className="event-bigtask__until">{t("challenges.big.finished")}</span>}
            {closing && <span className="event-bigtask__until">{closing}</span>}
        </span>
    </>;
    if (task.lock) return <div className="event-bigtask is-locked">{body}</div>;
    return <a className="event-bigtask" href={`/challenges?task=${encodeURIComponent(task.key)}`} onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        onOpen(task);
    }}>{body}</a>;
}

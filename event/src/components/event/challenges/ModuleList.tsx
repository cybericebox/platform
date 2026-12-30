"use client";

import {useEffect, useRef} from "react";
import {Check, Lock, Network} from "lucide-react";
import {useT} from "@/i18n/useT";
import {tPlural} from "@/i18n/t";
import {ModuleCover} from "@/components/event/ModuleCover";
import {EmptyState} from "@/components/ui/EmptyState";
import {blockingOf, BLOCKS_VIEW, type BoardBlocking} from "@/api/participantChallenges";
import {isTheory, isUnscored} from "./challengeBoardModel";
import {moduleTime, ownEnd, type BigTask} from "./bigTaskModel";
import {ModuleTags} from "./ModuleTags";
import {BlockedLines} from "./BlockedPage";
import {useSecond} from "./useSecond";
import {byOrder, type ModuleControl, type ModuleOrder} from "./modulePlanning";
import {ModuleSlot} from "./moduleSort";
import {Sortable} from "@/components/ui/Sortable";
import {moveItem} from "@/components/ui/sortableOrder";

// The first level of the list view: the modules alone, one block each. `shown` is what the filters leave; a module
// with no match is not listed, a shut one only while nothing is filtered.
export function ModuleList({tasks, shown, filtered, emptyMessage, onReset, eventFinish = null, blocking = [], planning, order, staff = false, returnTo, onOpen}: {
    tasks: BigTask[]; shown: ReadonlySet<string>; filtered: boolean; emptyMessage: string; onReset: () => void; eventFinish?: string | null; blocking?: BoardBlocking[];
    planning?: Map<string, ModuleControl>;
    order?: ModuleOrder;
    // Whoever runs the event has no progress of their own: how many tasks and points a module holds, nothing more.
    staff?: boolean;
    // The module the reader has just left: focus comes back to its row.
    returnTo?: string | null; onOpen: (key: string) => void;
}) {
    const t = useT()
    const now = useSecond(tasks.some(task => ownEnd(task, eventFinish) !== null));
    const rows = useRef(new Map<string, HTMLButtonElement>());
    useEffect(() => {
        if (returnTo) rows.current.get(returnTo)?.focus();
    }, [returnTo]);
    const listed = tasks.filter(task => task.challenges.some(item => shown.has(item.EventChallengeID)) || !filtered && !!task.lock);
    // A module of the event with nothing on the board yet (nothing is prepared before the start) stands for the organiser
    // all the same: its name, when participants get it and the way to set that up.
    const bare = filtered ? [] : [...planning ?? []].filter(([key]) => !tasks.some(task => task.key === key));
    if (!listed.length && !bare.length) return <div className="event-modules"><EmptyState picture="search" message={emptyMessage} action={filtered ? <button type="button" className="ib-btn" onClick={onReset}>{t("challenges.filter.reset")}</button> : undefined} /></div>;
    // The modules in their order, whether or not there is something on the board yet.
    const keys = byOrder([...listed.map(task => task.key), ...bare.map(([key]) => key)], key => key, order);
    const draggable = (key: string) => !!order?.ids.includes(key);
    const nameOf = (key: string) => tasks.find(task => task.key === key)?.title ?? planning?.get(key)?.name ?? "";
    const rowsOfList = <ul className="event-modules" aria-label={t("challenges.list.modules")}>{byOrder([...listed.map(task => {
        const counted = task.challenges.filter(item => !isTheory(item));
        const scored = counted.filter(item => !isUnscored(item));
        const points = scored.reduce((sum, item) => sum + item.Points, 0);
        const earned = scored.reduce((sum, item) => sum + (item.SolvedAt ? item.AwardedPoints ?? item.Points : 0), 0);
        const done = !staff && !task.lock && task.finished;
        const started = task.solved > 0 || counted.some(item => item.LastAnswer);
        const state = done ? "done" : started ? "started" : "new";
        const time = moduleTime(task, eventFinish, now);
        const control = planning?.get(task.key);
        // The organiser's board carries no pictures: the list of the modules of the event has them.
        const coverURL = task.coverURL ?? control?.coverURL;
        const blocked = task.lock?.kind === "confirmation" ? blockingOf(blocking, BLOCKS_VIEW).slice(0, 1) : [];
        const solves = counted.reduce((sum, item) => sum + (item.SolveCount ?? 0), 0);
        return <ModuleSlot key={task.key} as="li" id={draggable(task.key) ? task.key : undefined} name={task.title} className={`event-modules__item${done ? " is-done" : ""}${control?.mark ? " is-planned" : ""}${control?.problem ? " is-problem" : ""}${task.lock ? " is-locked" : ""}`}>{grip => <>
            <div className="event-modules__row">
                {grip}
                <button type="button" className="event-modules__open" disabled={!!task.lock && !control?.mark} aria-haspopup={control?.mark ? "menu" : undefined} ref={node => { if (node) rows.current.set(task.key, node); else rows.current.delete(task.key); }} onClick={() => control?.mark ? control.openMenu?.() : onOpen(task.key)}>
                    <span className="event-modules__body">
                        <span className="event-modules__head">
                            {task.lock && <Lock className="event-modules__mark" aria-hidden="true" />}
                            <span className="event-modules__name">{task.title}</span>
                            {task.challenges.some(item => item.Infrastructure) && <Network className="event-modules__machines" role="img" aria-label={t("challenges.big.machines")} />}
                            <ModuleTags tags={task.tags} />
                        </span>
                        {time && !blocked.length && <span className="event-modules__time">{time}</span>}
                        {(control?.mark || control?.live) && <span className="event-modules__plan">{control.mark || control.live}</span>}
                        {staff && !task.lock && counted.length > 0 && <span className="event-modules__facts ib-num">
                            <span>{tPlural("challenges.modules.taskCount", counted.length)}</span>
                            {points > 0 && <span>{tPlural("challenges.modules.pointCount", points)}</span>}
                            {solves > 0 && <span>{tPlural("challenges.modules.solveCount", solves)}</span>}
                        </span>}
                        {!staff && !task.lock && counted.length > 0 && <>
                            <span className="event-modules__facts ib-num">
                                <span>{tPlural("challenges.modules.tasks", task.total, {done: task.solved})}</span>
                                {points > 0 && <span>{tPlural("challenges.modules.points", points, {earned})}</span>}
                                <span className="event-modules__state">{done && <Check aria-hidden="true" />}{t(`challenges.modules.state.${state}`)}</span>
                            </span>
                            <span className="event-modules__meter" aria-hidden="true"><span style={{width: `${task.percent}%`}} /></span>
                        </>}
                    </span>
                    <span className="event-modules__art" aria-hidden="true">
                        {coverURL
                            // eslint-disable-next-line @next/next/no-img-element -- an uploaded file served by the API
                            ? <img src={coverURL} alt="" referrerPolicy="no-referrer" />
                            : <ModuleCover cover={task.cover ?? control?.cover} title={task.title} />}
                    </span>
                </button>
                <span className="event-modules__menu">{control?.menu}</span>
            </div>
            {control?.problem && <p className="event-modules__setup"><button type="button" className="ib-btn" onClick={control.setup}>{t("challenges.plan.setup")}</button></p>}
            {blocked.length > 0 && <p className="event-modules__blocked"><BlockedLines items={blocked} /></p>}
        </>}</ModuleSlot>;
    }), ...bare.map(([key, control]) => <ModuleSlot key={key} as="li" id={draggable(key) ? key : undefined} name={control.name} className={`event-modules__item is-locked${control.mark ? " is-planned" : ""}${control.problem ? " is-problem" : ""}`}>{grip => <>
        <div className="event-modules__row">
            {grip}
            <button type="button" className="event-modules__open is-bare" aria-haspopup="menu" onClick={control.openMenu}>
                <span className="event-modules__body">
                    <span className="event-modules__head"><span className="event-modules__name">{control.name}</span></span>
                    {(control.mark || control.live) && <span className="event-modules__plan">{control.mark || control.live}</span>}
                </span>
            </button>
            <span className="event-modules__menu">{control.menu}</span>
        </div>
        {control.problem && <p className="event-modules__setup"><button type="button" className="ib-btn" onClick={control.setup}>{t("challenges.plan.setup")}</button></p>}
    </>}</ModuleSlot>)], item => String(item.key), order)}</ul>;
    if (!order) return rowsOfList;
    const shownKeys = keys.filter(draggable);
    return <Sortable ids={shownKeys} itemName={nameOf} onMove={(from, to) => order.move(moveItem(order.ids, order.ids.indexOf(shownKeys[from]), order.ids.indexOf(shownKeys[to])))}>{rowsOfList}</Sortable>;
}

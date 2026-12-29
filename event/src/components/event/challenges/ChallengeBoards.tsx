"use client";

import { useT } from "@/i18n/useT"
import {tPlural} from "@/i18n/t";
import type {CSSProperties} from "react";
import {BookOpen, Lock, Network} from "lucide-react";
import {EmptyState} from "@/components/ui/EmptyState";
import type {OwnChallenge} from "@/api/participantChallenges";
import {ChallengeTile} from "./ChallengeTile";
import {ModuleTags} from "./ModuleTags";
import type {ModuleControl, ModuleOrder} from "./modulePlanning";
import {ModuleSlot} from "./moduleSort";
import {Sortable} from "@/components/ui/Sortable";
import {moveItem} from "@/components/ui/sortableOrder";
import {EventTooltip} from "@/components/ui/EventTooltip";

/** One module on the tiles board: its name, how far the reader is and the tiles of its tasks. */
export type TileSection = {
    key: string; name: string; visible: OwnChallenge[];
    // Opens the intro of the module; null when it has none or is closed.
    onIntro: (() => void) | null;
    // What keeps a closed module closed, and whether its time is over.
    lock: string | null; over: boolean;
    // For whoever may change the tasks: the planning mark and actions of the module.
    control?: ModuleControl;
    // How far the team is in the module, and whether its tasks have machines.
    solved: number; total: number; infrastructure: boolean;
    // What the module is worth and what of it is earned; no points to show when it is 0.
    points: number; earned: number;
    tags?: string[];
    // How many times its tasks were solved; named to whoever runs the event.
    solves?: number;
};

// «columns»: up to four modules side by side; more (or a narrow screen) stand as rows, never a sideways scroll.
const MOST_COLUMNS = 4;

// staff: whoever runs the event has no progress of their own, only what a module holds.
type BoardProps = {order?: ModuleOrder; staff?: boolean; columns?: boolean; sections: TileSection[]; acceptedID: string | null; team: boolean; difficulty?: boolean; onOpen: (challenge: OwnChallenge, tile: HTMLButtonElement) => void; emptyMessage: string; onResetFilters?: () => void};

export function TilesBoard({order, staff = false, columns = false, sections, acceptedID, team, difficulty, onOpen, emptyMessage, onResetFilters}: BoardProps) {
    const t = useT()
    const side = columns && sections.length > 1 && sections.length <= MOST_COLUMNS;
    const draggable = sections.filter(item => order?.ids.includes(item.key)).map(item => item.key);
    const board = <div className={`ib-board event-board${side ? " is-columns" : ""}`} style={side ? {"--event-board-columns": sections.length} as CSSProperties : undefined}>
        <div className="ib-board__body">
            {sections.map(item => <ModuleSlot key={item.key} as="section" id={draggable.includes(item.key) ? item.key : undefined} name={item.name} className={`ib-board__sec${item.control?.mark ? " is-planned" : ""}${item.control?.problem ? " is-problem" : ""}`} label={item.name}>{grip => <>
                <header className="ib-board__cat">
                    {grip}
                    <EventTooltip truncated placement="bottom" content={item.name}>{() => <h3 onClick={item.control?.mark ? item.control.openMenu : undefined}>{item.name}</h3>}</EventTooltip>
                    {item.onIntro && <EventTooltip content={t("challenges.intro.title")}>{() => <button type="button" className="event-board__intro" aria-label={t("challenges.intro.title")} onClick={item.onIntro!}><BookOpen aria-hidden="true" /></button>}</EventTooltip>}
                    <ModuleTags tags={item.tags} />
                    {item.infrastructure && <Network className="ib-board__infra" role="img" aria-label={t("challenges.modal.lab")} />}
                    {item.over && <span className="event-board__note">{t("challenges.big.finished")}</span>}
                    {item.control?.mark && <span className="event-board__note">{item.control.mark}</span>}
                    {item.control?.menu}
                    {staff && item.lock === null && item.total > 0 && <span className="event-board__facts ib-num">
                        <span>{tPlural("challenges.modules.taskCount", item.total)}</span>
                        {item.points > 0 && <b>{tPlural("challenges.modules.pointCount", item.points)}</b>}
                        {!!item.solves && <span>{tPlural("challenges.modules.solveCount", item.solves)}</span>}
                    </span>}
                    {!staff && item.lock === null && item.total > 0 && <>
                        <span className="event-board__facts ib-num">
                            <span>{tPlural("challenges.modules.solved", item.total, {done: item.solved})}</span>
                            {item.points > 0 && <b>{tPlural("challenges.modules.points", item.points, {earned: item.earned})}</b>}
                        </span>
                        <span className="event-board__meter" aria-hidden="true"><span style={{width: `${item.solved / item.total * 100}%`}} /></span>
                    </>}
                </header>
                {item.control?.problem && <p className="event-board__setup"><button type="button" className="ib-btn" onClick={item.control.setup}>{t("challenges.plan.setup")}</button></p>}
                {item.lock !== null && <p className="event-board__lock"><Lock className="ib-icon" aria-hidden="true" />{item.lock || t("challenges.big.closed")}</p>}
                {item.visible.length > 0 && <div className="ib-tiles">{item.visible.map(challenge => <ChallengeTile key={challenge.EventChallengeID} challenge={challenge} team={team} difficulty={difficulty} accepted={acceptedID === challenge.EventChallengeID} onOpen={item.control?.mark ? () => item.control?.openMenu?.() : onOpen} />)}</div>}
            </>}</ModuleSlot>)}
            {!sections.length && <div className="ib-board__state"><EmptyState message={emptyMessage} picture={onResetFilters ? "search" : "cards"} />{onResetFilters && <button type="button" className="ib-btn ib-btn--sm" onClick={onResetFilters}>{t("challenges.filter.reset")}</button>}</div>}
        </div>
    </div>;
    if (!order) return board;
    return <Sortable grid={side} ids={draggable} itemName={id => sections.find(item => item.key === id)?.name ?? ""}
        onMove={(from, to) => order.move(moveItem(order.ids, order.ids.indexOf(draggable[from]), order.ids.indexOf(draggable[to])))}>{board}</Sortable>;
}


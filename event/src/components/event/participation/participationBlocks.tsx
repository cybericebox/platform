"use client";

import { useLang, useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useState, type ReactNode} from "react";
import {FirstSolveBadge} from "@/components/event/challenges/FirstSolveBadge";
import type {ParticipationSolve} from "@/api/participationStats";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {exactTime, relativeTime, successRate} from "./participationStatsModel";
import type {EmptyKind} from "@ui/state-pictures/StatePicture";

export type BlockState = "loading" | "error" | "empty" | "ready";

// The numbers of one person or team, on the line of the name. A figure that is zero says nothing and is left out.
export function HeadNumbers({progress, points, pointsLabel, solved, attempts, correct, firstBloods, hints}: {progress?: {solved: number; total: number}; points?: string; pointsLabel: string; solved: number; attempts: number; correct: number; firstBloods: number; hints: number}) {
    const t = useT()
    const rate = successRate(correct, attempts);
    // Three figures say how one does; the rest waits behind the «?» of the attempts.
    const more = [
        rate !== null && t("participation.stats.attempts.rate", {rate}),
        firstBloods > 0 && `${t("participation.stats.firstBloods")}: ${formatNumber(firstBloods)}`,
        hints > 0 && `${t("participation.stats.hints")}: ${formatNumber(hints)}`,
    ].filter(Boolean).join(" · ");
    return <dl className="event-pp-head__score">
        {/* How far one got leads; a place stands in the rating only. */}
        {progress && progress.total > 0 && <div><dt>{t("participation.stats.done")}</dt><dd>{t("participation.stats.outOf", {solved: progress.solved, total: progress.total})}</dd></div>}
        {points !== undefined && <div><dt>{pointsLabel}</dt><dd>{points}</dd></div>}
        {solved > 0 && !(progress && progress.total > 0) && <div><dt>{t("participation.stats.solves")}</dt><dd>{formatNumber(solved)}</dd></div>}
        {attempts > 0 && <div><dt>{t("participation.stats.attempts")}{more && <EventTooltip help content={more}>{id => <button type="button" className="event-cmodal__help" aria-label={t("participation.stats.attempts.more")} aria-describedby={id}>?</button>}</EventTooltip>}</dt><dd>{formatNumber(attempts)}</dd></div>}
    </dl>;
}

export function Card({title, heading, note, actions, children, foot, flush = false, id}: {heading?: string; title: string; note?: ReactNode; actions?: ReactNode; children: ReactNode; foot?: ReactNode; flush?: boolean; id?: string}) {
    return <section className="event-pp-card" aria-label={title} id={id}>
        <header className="event-pp-card__head"><h2>{heading ?? title}</h2>{note && <p>{note}</p>}{actions && <div className="event-pp-card__actions">{actions}</div>}</header>
        <div className={`event-pp-card__body${flush ? " event-pp-card__body--flush" : ""}`}>{children}</div>
        {foot && <div className="event-pp-card__foot">{foot}</div>}
    </section>;
}

// The loading / error / empty states of a data block, centred in the block's own frame.
export function BlockStates({state, event, loadingLabel, errorMessage, emptyMessage, onRetry, error, emptyPicture, height = 240}: {
    state: Exclude<BlockState, "ready">; event: PublicEventInfo; loadingLabel: string; errorMessage: string; emptyMessage: string; emptyPicture?: EmptyKind; onRetry?: () => void; error?: unknown; height?: number;
}) {
    return <div className="event-pp-state" style={{"--event-block-state-h": `${height}px`} as React.CSSProperties}>
        {state === "loading" && <EventLoading event={event} label={loadingLabel} />}
        {state === "error" && <EventLoadError message={errorMessage} onRetry={onRetry} error={error} />}
        {state === "empty" && <EmptyState message={emptyMessage} picture={emptyPicture ?? "list"} />}
    </div>;
}

const numberFormat = () => new Intl.NumberFormat(getLocale());
export const formatNumber = (value: number) => numberFormat().format(value);

export function TimeCell({iso, now}: {iso: string; now: number}) {
    useLang()
    return <EventTooltip content={exactTime(iso)}>{id => <time className="event-pp-time" dateTime={iso} aria-describedby={id} tabIndex={0}>{relativeTime(iso, now)}</time>}</EventTooltip>;
}

const PAGE = 10;

// Solved tasks, newest first: task, category, points, time, the solver in a team, a first-blood mark. Wrong attempts are never listed.
export function SolvesTable({event, state, solves, now, showSolver, error, onRetry, title}: {
    event: PublicEventInfo; state: BlockState; solves: ParticipationSolve[]; now: number; showSolver: boolean; error?: unknown; onRetry?: () => void; title: string;
}) {
    const t = useT()
    const [shown, setShown] = useState(PAGE);
    const rows = [...solves].sort((a, b) => Date.parse(b.SolvedAt) - Date.parse(a.SolvedAt));
    // Solves that gave nothing have no column of points.
    const scored = rows.some(row => row.Points > 0);
    return <Card title={title} flush>
        {state !== "ready" ? <BlockStates state={state} event={event} loadingLabel={t("participation.solves.loading")} errorMessage={t("participation.solves.failed")} emptyMessage={t("participation.solves.empty")} emptyPicture="list" onRetry={onRetry} error={error} height={300} /> : <>
            <div className="event-pp-table__scroll event-pp-table__scroll--solves"><table className="event-pp-table"><thead><tr>
                {showSolver && <th>{t("participation.my.who")}</th>}<th>{t("participation.solves.task")}</th>{scored && !showSolver && <th className="is-num">{t("participation.solves.points")}</th>}
                <th className="is-nowrap">{t("participation.solves.time")}</th>
            </tr></thead><tbody>{rows.slice(0, shown).map(solve => <tr key={`${solve.EventChallengeID}-${solve.SolvedAt}`}>
                {showSolver && <td className="is-who">{solve.SolvedByName || "—"}</td>}
                <td className="is-task"><span className="event-pp-table__name">{solve.ChallengeName}{solve.FirstBlood && <FirstSolveBadge />}</span>{solve.Category && <span className="event-pp-table__group">{solve.Category}</span>}</td>
                {scored && !showSolver && <td className="is-num is-points">{solve.Points ? formatNumber(solve.Points) : "—"}</td>}
                <td className="is-nowrap is-when"><TimeCell iso={solve.SolvedAt} now={now} /></td>
            </tr>)}</tbody></table></div>
            {rows.length > shown && <div className="event-pp-more"><button type="button" className="ib-btn ib-btn--sm" onClick={() => setShown(current => current + PAGE)}>{t("participation.solves.more", {count: rows.length - shown})}</button></div>}
        </>}
    </Card>;
}

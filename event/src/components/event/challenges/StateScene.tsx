"use client";

import {useEffect, useRef, useState, type ReactNode} from "react";
import Link from "next/link";
import {useT} from "@/i18n/useT";
import {tPlural} from "@/i18n/t";
import {EventStatePicture, type EventState} from "@ui/state-pictures/EventStatePicture";
import {PageOutline, type OutlineKind} from "@ui/page-outline/PageOutline";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {useLiveResults} from "../live/useLiveResults";
import {useParticipationStats} from "../participation/useParticipationStats";
import {useOwnProgress} from "../participation/useOwnProgress";
import {useParticipantContext} from "../ParticipantShell";
import {resultsHref} from "../results/resultsEntry";
import {momentWords, startPreposition} from "./challengeBoardModel";
import {countdownText} from "./BreakLine";
import "./stateScene.css";

// The corner outline follows the meaning of the state, and is never the thing its own picture shows.
const OUTLINE: Record<EventState, OutlineKind> = {before: "servers", break: "servers", hidden: "servers", pending: "laptop", noTeam: "laptop", finished: "shield", closed: "shield", unsolved: "network"};

// A state that is alone in its area: its picture, its name and what stands under it, in the exact centre.
export function StateScene({kind, title, share, clock, reached, children}: {kind: EventState; title: string; share?: number | null; clock?: ReactNode; reached?: boolean; children?: ReactNode}) {
    return <section className="event-scene" data-kind={kind} aria-label={title}>
        <EventStatePicture state={kind} share={share} clock={clock} reached={reached} />
        <h2>{title}</h2>
        {children}
        <PageOutline kind={OUTLINE[kind]} />
    </section>;
}

export {momentWords, startPreposition};

// The clock inside the ring: hours, minutes and seconds; more than a day ahead, the days on their own line.
export function sceneClock(leftMs: number): ReactNode {
    const total = Math.max(0, Math.ceil(leftMs / 1000));
    const days = Math.floor(total / 86_400);
    if (days === 0) return countdownText(total * 1000);
    return <><small>{tPlural("states.days", days)}</small>{countdownText((total % 86_400) * 1000).slice(0, 5)}</>;
}

// A wait with a moment at its end. Timed (the organizer shows the countdown and both ends are known) the ring holds the
// share that passed and the clock; otherwise the sign stands alone. A screen reader hears the words under the picture,
// never the seconds.
export function TimedScene({kind, from, until, countdown, title, note, onZero, children}: {
    kind: "before" | "break" | "hidden"; from: string | null | undefined; until: string | null; countdown: boolean; title: string; note?: string; onZero?: () => void; children?: ReactNode;
}) {
    const end = until ? Date.parse(until) : NaN;
    const start = from ? Date.parse(from) : NaN;
    const [now, setNow] = useState(() => Date.now());
    const fired = useRef<number | null>(null);
    useEffect(() => {
        if (!Number.isFinite(end)) return;
        const id = setInterval(() => {
            const current = Date.now();
            setNow(current);
            if (current >= end && fired.current !== end) { fired.current = end; onZero?.(); }
        }, 1000);
        return () => clearInterval(id);
    }, [end, onZero]);
    const timed = countdown && end > start;
    return <StateScene kind={kind} title={title} share={timed ? Math.min(1, Math.max(0, (now - start) / (end - start))) : null}
        clock={timed ? <span aria-hidden="true">{sceneClock(end - now)}</span> : null} reached={kind === "before" && timed && now >= end}>
        {/* The line holds its place also when it says nothing: a time set while people wait must not move the page. */}
        <p className="event-scene__note">{note}</p>
        {children}
    </StateScene>;
}

// Between two parts there is nothing to answer.
export function BreakScene({from, until, countdown, onZero}: {from: string | null; until: string | null; countdown: boolean; onZero?: () => void}) {
    const t = useT()
    const [now] = useState(() => Date.now());
    return <TimedScene kind="break" from={from} until={until} countdown={countdown} onZero={onZero} title={t("states.break.title")}
        note={until ? t("states.break.next", momentWords(until, now)) : undefined} />;
}

// After the finish: the own points, and the way to the results where they are open.
export function FinishScene({event}: {event: PublicEventInfo}) {
    const t = useT()
    const access = useParticipantContext();
    const ownTeamID = access?.ownTeam?.ID ?? null;
    const {results} = useLiveResults(event.EventID, true, {reader: true});
    const {stats} = useParticipationStats(event.EventID, {preview: false, enabled: !!ownTeamID});
    const row = results.data?.Scoreboard.find(item => item.TeamID === ownTeamID);
    const progress = useOwnProgress(event.EventID, !!ownTeamID);
    const hidden = results.data?.Display.OwnPointsHidden === true;
    const points = hidden || progress?.points === false ? undefined : row?.Points ?? stats?.Points;
    // Without a row in the results how far one got is the figure.
    const done = !row && progress && progress.total > 0 ? progress : null;
    const href = results.isError ? null : resultsHref(access?.participantInfo ?? event, {staff: false, started: true});
    // Without a point there is nothing to count: the title and the way to the results are all.
    return <StateScene kind="finished" title={t("states.finished.title")}>
        {(done || points !== 0 && (row || points !== undefined)) && <dl className="event-scene__numbers">
            {done && <div><dt>{t("participation.stats.done")}</dt><dd className="ib-num">{t("participation.stats.outOf", {solved: done.solved, total: done.total})}</dd></div>}
            {points !== undefined && points !== 0 && <div><dt>{tPlural("states.points", points)}</dt><dd className="ib-num">{points}</dd></div>}
        </dl>}
        {href && <Link className="ib-btn" href={href}>{t("nav.results")}</Link>}
    </StateScene>;
}

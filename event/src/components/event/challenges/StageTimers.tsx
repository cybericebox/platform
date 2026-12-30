"use client";

import { useT } from "@/i18n/useT"
import {useEffect, useRef, useState} from "react";
import type {OwnBoard} from "@/api/participantChallenges";
import {CountdownClock} from "@/components/event/EventCountdown";
import {TimeLabel} from "../TimeLabel";
import {BreakLine} from "./BreakLine";

// The stage timers of the board header, next to the event timer: inside a stage whose countdown is visible,
// “Stage … · Time left in the stage”; during a break, “Break until …”. They count against the server's clock
// (ServerNow, carried by the offset), never the browser's own.
export function StageTimers({board, offset, onZero}: {board: Pick<OwnBoard, "CurrentStage" | "NextOpensAt"> & Partial<Pick<OwnBoard, "Stages">>; offset: number; onZero: () => void}) {
    const t = useT()
    const stage = board.CurrentStage;
    const target = stage?.EndsAt ?? board.NextOpensAt;
    const targetMs = target ? Date.parse(target) : NaN;
    const [now, setNow] = useState(() => Date.now() + offset);
    const ticking = Number.isFinite(targetMs);
    // onZero fires once per target: the refetch it triggers moves the target on.
    const firedFor = useRef<number | null>(null);
    useEffect(() => {
        if (!ticking) return;
        const tick = () => {
            const current = Date.now() + offset;
            setNow(current);
            if (current >= targetMs && firedFor.current !== targetMs) { firedFor.current = targetMs; onZero(); }
        };
        const id = setInterval(tick, 1000);
        return () => clearInterval(id);
    }, [ticking, targetMs, offset, onZero]);
    if (!ticking || !target) return null;
    if (stage?.EndsAt) {
        // The only part of an event is no part to anybody: the event simply ends.
        const place = board.Stages?.findIndex(item => item.ID === stage.ID) ?? -1;
        const only = place <= 0 && stage.Last;
        const part = only ? null : stage.Name || (place >= 0 ? t("manage.stages.partN", {n: place + 1}) : null);
        const aria = part ? t("time.partAria", {part}) : t("time.toEnd");
        return <section className="event-countdown event-countdown--stage" aria-label={aria}>
            <div className="event-countdown__text">
                <span className="event-countdown__label"><TimeLabel name={part} label={part ? t("time.partLeft", {part}) : t("time.toEnd")} /></span>
            </div>
            <CountdownClock target={targetMs} now={now} label={aria} />
        </section>;
    }
    return <BreakLine until={target} offset={offset} />;
}

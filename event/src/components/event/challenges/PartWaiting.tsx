"use client";

import { useT } from "@/i18n/useT"
import {useEffect, useRef, useState} from "react";
import {EmptyState} from "@/components/ui/EmptyState";
import {waitingClock} from "./WaitingPage";

// The board when a part is about to begin (the organizer pressed its button: only the moment is known, no name and no task)
// or is open without the team (the team is not in it). The clock is the one of the start of the event.
export function PartWaiting({startsAt, waiting, onZero}: {startsAt: string | null; waiting: boolean; onZero: () => void}) {
    const t = useT()
    const [now, setNow] = useState(() => Date.now());
    const fired = useRef(false);
    const target = startsAt ? Date.parse(startsAt) : null;
    useEffect(() => {
        if (target === null) return;
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [target]);
    useEffect(() => {
        if (target !== null && now >= target && !fired.current) { fired.current = true; onZero(); }
    }, [now, target, onZero]);
    if (target === null) return <EmptyState picture="cards" message={waiting ? t("challenges.part.waiting") : t("challenges.emptyMessage")} />;
    const clock = waitingClock(Math.max(0, target - now));
    return <div className="event-waiting">
        <p className="event-waiting__line">{t("challenges.part.countdown")}</p>
        <p className={`event-waiting__clock ib-num${clock.last ? " is-last" : ""}`} role="timer" aria-live="off" aria-label={t("challenges.part.countdown")}>{clock.text}</p>
    </div>;
}

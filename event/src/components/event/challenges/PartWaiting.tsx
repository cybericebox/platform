"use client";

import {useState} from "react";
import {useT} from "@/i18n/useT";
import {momentWords, StateScene, TimedScene} from "./StateScene";

// The board with nothing on it: a part is about to begin (the organizer pressed its button: only the moment is known,
// no name and no task), one is open without the team (the team is not in it), or the next one is not opened yet.
export function PartWaiting({startsAt, from, countdown, waiting, solo = false, onZero}: {startsAt: string | null; from: string | null; countdown: boolean; waiting: boolean; solo?: boolean; onZero: () => void}) {
    const t = useT()
    const [now] = useState(() => Date.now());
    if (startsAt) return <TimedScene kind="hidden" from={from} until={startsAt} countdown={countdown} onZero={onZero} title={t("challenges.part.countdown")}
        note={t("challenges.waiting.start", momentWords(startsAt, now))} />;
    if (waiting) return <StateScene kind="closed" title={t(solo ? "challenges.part.waitingSolo" : "challenges.part.waiting")} />;
    return <StateScene kind="hidden" title={t("challenges.part.later")} />;
}

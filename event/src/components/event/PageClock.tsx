"use client";

import {useEffect, useState} from "react";
import {useT} from "@/i18n/useT";
import {tPlural} from "@/i18n/t";

const pad = (value: number) => String(value).padStart(2, "0");

type Schedule = {StartTime: string; FinishTime?: string | null};

// Time left until the finish while the event runs; nothing before the start, after the finish or without a finish.
export function towerClock(event: Schedule, now: number): string | null {
    const start = Date.parse(event.StartTime);
    const finish = event.FinishTime ? Date.parse(event.FinishTime) : NaN;
    if (!Number.isFinite(finish) || now >= finish || (Number.isFinite(start) && now < start)) return null;
    const total = Math.floor((finish - now) / 1000);
    // Two days and more read in days: a count of a hundred hours says nothing.
    if (total >= 48 * 3600) return `${tPlural("countdown.days", Math.floor(total / 86400))} ${pad(Math.floor(total / 3600) % 24)}:${pad(Math.floor(total / 60) % 60)}`;
    return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
}

// The same time for the folded menu, where only a few characters fit: whole days from two days on, else hours and minutes.
export function towerClockShort(event: Schedule, now: number): string | null {
    if (towerClock(event, now) === null) return null;
    const total = Math.floor((Date.parse(event.FinishTime!) - now) / 1000);
    return total >= 48 * 3600 ? tPlural("states.days", Math.floor(total / 86400)) : `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}`;
}

// Whether the event is over, checked again at its finish. The running time stands in one place only: the side menu.
export function useFinished(event: Schedule | null | undefined): boolean {
    const [now, setNow] = useState(() => Date.now());
    const finish = event?.FinishTime ? Date.parse(event.FinishTime) : NaN;
    const finished = Number.isFinite(finish) && now >= finish;
    useEffect(() => {
        if (!Number.isFinite(finish) || finished) return;
        const id = setTimeout(() => setNow(Date.now()), Math.min(Math.max(finish - Date.now(), 0) + 50, 2_000_000_000));
        return () => clearTimeout(id);
    }, [finish, finished]);
    return finished;
}

// The right end of a page line after the finish.
export function FinishedNote() {
    const t = useT()
    return <span className="event-line__clock">{t("countdown.finished")}</span>;
}

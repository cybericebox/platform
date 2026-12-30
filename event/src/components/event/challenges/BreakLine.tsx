"use client";

import {useEffect, useRef, useState} from "react";
import {Coffee} from "lucide-react";
import {useT} from "@/i18n/useT";
import {formatClock} from "./challengeBoardModel";

const pad = (value: number) => String(value).padStart(2, "0");

// What one who may still answer reads above a task during a break.
export function BreakMark({until}: {until: string}) {
    const t = useT()
    return <p className="event-mark" role="status"><Coffee aria-hidden="true" />{t("challenges.stage.break", {time: formatClock(until)})}</p>;
}

export function countdownText(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
}

// A break in one calm line: «Перерва · залишилось 02:14:33»; a reader hears when it ends. `offset` brings the browser's clock to the server's;
// `onZero` fires once when the break ends.
export function BreakLine({until, offset = 0, onZero}: {until: string; offset?: number; onZero?: () => void}) {
    const t = useT()
    const end = Date.parse(until);
    const [now, setNow] = useState(() => Date.now() + offset);
    const fired = useRef<number | null>(null);
    useEffect(() => {
        const id = setInterval(() => {
            const current = Date.now() + offset;
            setNow(current);
            if (current >= end && fired.current !== end) { fired.current = end; onZero?.(); }
        }, 1000);
        return () => clearInterval(id);
    }, [end, offset, onZero]);
    return <p className="event-break" role="status" aria-label={t("challenges.stage.break", {time: formatClock(until)})}>{t("time.breakLeft")}<span className="ib-num" aria-hidden="true"> {countdownText(end - now)}</span></p>;
}

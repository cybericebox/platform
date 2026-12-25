"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useEffect, useState} from "react";
import {Shield} from "lucide-react";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {useEventVpn} from "@/components/event/vpn/EventVpn";
import {t} from "@/i18n/t";
import {formatClock} from "./challengeBoardModel";
import {richMessage} from "./richMessage";
import {GatePicture} from "@/components/state-pictures/GatePicture";

// The countdown replaces the line in the last minutes before the start (when the organizer shows it).
const COUNTDOWN_FROM_MS = 10 * 60_000;
const NUMBER_ONLY_MS = 10_000;

const pad = (value: number) => String(value).padStart(2, "0");

// «03:55», «1:03:55» when there are hours; the last ten seconds are only the number.
export function waitingClock(leftMs: number): {text: string; last: boolean} {
    const total = Math.max(0, Math.ceil(leftMs / 1000));
    if (leftMs <= NUMBER_ONLY_MS) return {text: String(total), last: true};
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor(total / 60) % 60;
    return {text: hours > 0 ? `${hours}:${pad(minutes)}:${pad(total % 60)}` : `${pad(minutes)}:${pad(total % 60)}`, last: false};
}

// Ukrainian «о» becomes «об» before a vowel: «об 11:00», «о 12:00».
export const startPreposition = (hours: number) => t(hours === 11 ? "challenges.waiting.atVowel" : "challenges.waiting.at");

// Before the start: one line with the start (the date only when it is not today), and in the last minutes only the
// number; a VPN button while the team is not connected. Nothing else: no points, no place, no captions.
export function WaitingPage({event}: {event: Pick<PublicEventInfo, "StartTime" | "ShowStartCountdown">}) {
    const t = useT()
    const vpn = useEventVpn();
    const [now, setNow] = useState(() => Date.now());
    const start = new Date(event.StartTime);
    const left = start.getTime() - now;
    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, []);
    const today = new Date(now).toDateString() === start.toDateString();
    const date = today ? "" : `${start.toLocaleDateString(getLocale(), {day: "numeric", month: "long"})} `;
    const counting = event.ShowStartCountdown && left > 0 && left <= COUNTDOWN_FROM_MS;
    const clock = waitingClock(left);
    return <div className="event-waiting">
        {left > 0 && <GatePicture still={counting} />}
        {counting
            ? <p className={`event-waiting__clock ib-num${clock.last ? " is-last" : ""}`} role="timer" aria-live="off" aria-label={t("countdown.start")}>{clock.text}</p>
            : <p className="event-waiting__line">{richMessage(t("challenges.waiting.start", {date, at: startPreposition(start.getHours())}), {time: <span className="ib-num">{formatClock(event.StartTime)}</span>})}</p>}
        {vpn.available && vpn.connected !== true && <button type="button" className="ib-btn" onClick={vpn.openVpn}><Shield aria-hidden="true" />{t("challenges.modal.vpnOpen")}</button>}
    </div>;
}

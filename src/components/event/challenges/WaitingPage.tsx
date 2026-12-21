"use client";

import {useEffect, useState} from "react";
import {Shield} from "lucide-react";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {CountdownClock} from "@/components/event/EventCountdown";
import {useEventVpn} from "@/components/event/vpn/EventVpn";
import {t} from "@/i18n/t";
import {formatClock} from "./challengeBoardModel";

// The countdown replaces the line in the last minutes before the start (when the organizer shows it).
const COUNTDOWN_FROM_MS = 10 * 60_000;

// Before the start: one line with the start, and in the last minutes only the number; a VPN button while the team
// is not connected. Nothing else: no points, no place, no captions.
export function WaitingPage({event}: {event: Pick<PublicEventInfo, "StartTime" | "ShowStartCountdown">}) {
    const vpn = useEventVpn();
    const [now, setNow] = useState(() => Date.now());
    const start = Date.parse(event.StartTime);
    const left = start - now;
    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, []);
    const today = new Date(now).toDateString() === new Date(start).toDateString();
    const when = today ? formatClock(event.StartTime)
        : new Date(start).toLocaleString("uk-UA", {day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: false});
    const counting = event.ShowStartCountdown && left > 0 && left <= COUNTDOWN_FROM_MS;
    return <div className="event-waiting">
        {counting ? <CountdownClock target={start} now={now} label={t("countdown.start")} /> : <p className="event-waiting__line">{t("challenges.waiting.start", {time: when})}</p>}
        {vpn.available && vpn.connected !== true && <button type="button" className="ib-btn" onClick={vpn.openVpn}><Shield aria-hidden="true" />{t("challenges.modal.vpnOpen")}</button>}
    </div>;
}

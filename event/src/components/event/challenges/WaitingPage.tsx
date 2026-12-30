"use client";

import {useState} from "react";
import {Shield} from "lucide-react";
import {useT} from "@/i18n/useT";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {useEventVpn} from "@/components/event/vpn/EventVpn";
import {momentWords, TimedScene} from "./StateScene";

// Before the start: when it begins, the countdown in the ring when the organizer shows it, and a VPN button while the
// team is not connected. Nothing else: no points, no place.
export function WaitingPage({event}: {event: Pick<PublicEventInfo, "StartTime" | "PublishTime" | "ShowStartCountdown">}) {
    const t = useT()
    const vpn = useEventVpn();
    const [now] = useState(() => Date.now());
    return <TimedScene kind="before" from={event.PublishTime} until={event.StartTime} countdown={event.ShowStartCountdown} title={t("challenges.waiting.start", momentWords(event.StartTime, now))}>
        {vpn.available && vpn.connected !== true && <button type="button" className="ib-btn" onClick={vpn.openVpn}><Shield aria-hidden="true" />{t("challenges.modal.vpnOpen")}</button>}
    </TimedScene>;
}

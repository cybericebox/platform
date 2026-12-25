"use client";

import { useT } from "@/i18n/useT"
import {Menu} from "lucide-react";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {EventBrandLogo} from "./EventBrandLogo";
import {EventLoading} from "./EventLoading";

// The participant's frame before the person is known: the tower's column (on a phone the top bar) and the page, with the
// event's own name and mark and nothing about an account: no sections, no team, no clock. It repeats the boxes of
// ParticipantFrame (ParticipantTower), so nothing moves when that one takes its place. A folded tower is known before
// the first paint from the mark the theme script leaves on <html>.
export function ParticipantFramePending({event}: {event: PublicEventInfo}) {
    const t = useT()
    return <div className="ib-event-shell event-participant-shell event-frame-pending">
        <div className="ib-event-shell__layout">
            <header className="ib-event-shell__mbar ib-mass ib-mass-waves">
                <span className="ib-event-shell__mbtn" aria-hidden="true"><Menu className="ib-icon" /></span>
                <span className="ib-event-shell__mname">{event.Name}</span>
            </header>
            <aside className="ib-tower ib-mass ib-mass-waves" aria-hidden="true">
                <div className="ib-tower__head">
                    <span className="event-tower__brand"><EventBrandLogo event={event} className="ib-tower__crest" /></span>
                    <div className="ib-tower__title"><b className="ib-tower__event">{event.Name}</b></div>
                </div>
            </aside>
            <main id="main" tabIndex={-1} className="ib-event-shell__main event-guest-main">
                <div className="event-page-content"><EventLoading event={event} full label={t("shell.loadingEventFull")} /></div>
            </main>
        </div>
    </div>;
}

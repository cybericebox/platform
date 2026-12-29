"use client";

import { useT } from "@/i18n/useT"
import {Menu} from "lucide-react";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {EventBrandLogo} from "./EventBrandLogo";
import {EventLoading} from "./EventLoading";

// The participant's frame before the person is known: the menu's column (on a phone the top bar) and the page, with the
// event's own name and mark and nothing about an account: no sections, no team, no clock. It repeats the boxes of
// ParticipantFrame (ParticipantTower), so nothing moves when that one takes its place. A folded menu is known before
// the first paint from the mark the theme script leaves on <html>.
export function ParticipantFramePending({event}: {event: PublicEventInfo}) {
    const t = useT()
    return <div className="ib-admin-shell event-participant-shell event-frame-pending">
        <div className="ib-admin-shell__layout">
            <aside className="ib-admin-side ib-mass" aria-hidden="true">
                <div className="ib-admin-side__head">
                    <div className="event-side-head"><span className="event-manage-brand">
                        <EventBrandLogo event={event} className="ib-admin-side__crest" />
                        <div className="ib-admin-side__title"><b>{event.Name}</b></div>
                    </span></div>
                </div>
            </aside>
            <div className="ib-admin-shell__main">
                <header className="ib-topbar event-frame-pending__bar">
                    <span className="ib-topbar__icon-btn ib-topbar__menu" aria-hidden="true"><Menu size={20} /></span>
                    <p className="ib-topbar__title">{event.Name}</p>
                </header>
                <main id="main" tabIndex={-1} className="ib-admin-shell__scroll event-guest-main">
                    <div className="event-page-content"><EventLoading event={event} full label={t("shell.loadingEventFull")} /></div>
                </main>
            </div>
        </div>
    </div>;
}

"use client";

import { useT } from "@/i18n/useT"
import type {PublicEventInfo} from "@/types/publicEventInfo";
import type {ReactNode} from "react";
import Link from "next/link";
import {EventBrandLogo} from "./EventBrandLogo";
import {EventHeaderActions} from "./EventNavigation";

// The shell frame without data: the guest navbar, or the /manage sidebar and top bar.
// While the API is unreachable its content area is empty under the outage modal; a
// screen that failed to load shows its error inside it. Without event data it carries
// the platform crest and name.
export function OutageShell({manage = false, event = null, children}: {manage?: boolean; event?: PublicEventInfo | null; children?: ReactNode}) {
    const t = useT()
    const name = event?.Name || t("meta.brand");
    if (manage) {
        return <div className="event-manage-frame">
            <div className="ib-admin-shell event-manage-shell">
                <div className="ib-admin-shell__layout">
                    <aside className="ib-admin-side ib-mass" aria-label={t("manage.nav.eventManagement")}>
                        <div className="ib-admin-side__head">
                            <Link className="event-manage-brand" href="/"><EventBrandLogo event={event} className="ib-admin-side__crest" /><div className="ib-admin-side__title"><b>{name}</b><small>{t("manage.nav.eventManagement")}</small></div></Link>
                        </div>
                    </aside>
                    <div className="ib-admin-shell__main">
                        <header className="ib-topbar">{children && event && <div className="ib-topbar__actions"><EventHeaderActions event={event} authenticated inbox={false} /></div>}</header>
                        <main id="main" tabIndex={-1} className="ib-admin-shell__scroll">{children}</main>
                    </div>
                </div>
            </div>
        </div>;
    }
    return <div className="event-guest-shell">
        <header className="ib-navbar event-navbar">
            <div className="ib-navbar__bar">
                <Link className="ib-navbar__brand" href="/" aria-label={t("nav.brand", {name})}><EventBrandLogo event={event} className="ib-navbar__crest" /><span className="ib-navbar__name">{name}</span></Link>
                <nav className="ib-navbar__nav" aria-label={t("nav.sections")} />
                <div className="ib-navbar__actions" />
            </div>
        </header>
        <main id="main" tabIndex={-1} className="event-guest-main">{children}</main>
    </div>;
}

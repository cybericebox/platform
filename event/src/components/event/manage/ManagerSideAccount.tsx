"use client";

import { useT } from "@/i18n/useT"
import {Bell} from "lucide-react";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {InboxButton} from "@/components/user-menus/InboxButton";
import "@/components/user-menus/user-menus.css";
import {AccountMenu} from "../EventNavigation";
import {useAccountKey} from "../useAccountKey";
import {useEventOnly} from "../signin/useEventOnly";

// The bell and the account at the bottom of the side menu (a wide screen; on a phone they are in the top bar).
export function ManagerSideAccount({event, inbox}: {event: PublicEventInfo; inbox: boolean}) {
    const t = useT()
    const eventOnly = useEventOnly();
    // another account starts its bell from nothing
    const account = useAccountKey();
    return <>
        {inbox && <InboxButton key={account} side="right" align="end" event={{id: event.EventID, otherEventsHref: `${process.env.NEXT_PUBLIC_MAIN_SITE_URL}/?inbox`, thisSiteOnly: eventOnly}}
            trigger={(label, badge) => <button type="button" aria-label={label} className="ib-admin-side__item">
                <Bell aria-hidden="true" /><span className="ib-admin-side__label">{t("inbox.title")}</span>{badge && <span aria-hidden="true" className="ib-admin-side__count">{badge}</span>}
            </button>} />}
        <AccountMenu event={event} approved={false} pinned={false} theme side />
    </>;
}

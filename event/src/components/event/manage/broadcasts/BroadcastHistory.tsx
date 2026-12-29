"use client";

import {useT} from "@/i18n/useT"
import {getEventBroadcastsPage, type Broadcast} from "@/api/manageBroadcasts";
import {formatDateTime} from "@/utils/dateTime";
import {BroadcastsList, type BroadcastsSource} from "@ui/notifications/broadcasts/BroadcastsList";
import {useManager} from "../ManagerShell";
import {PageAction, PageName} from "../PageLine";
import {audienceLabel} from "./broadcastModel";
import "./broadcasts.css";

export function formatBroadcastTime(value: string): string {
    return formatDateTime(value);
}

export function BroadcastStatus({status}: {status: Broadcast["Status"]}) {
    const t = useT()
    return <span className={`event-manage-participants__status ${status === "done" ? "is-2" : status === "failed" ? "is-3" : "is-1"}`}>{t(`manage.broadcasts.status.${status}`)}</span>;
}

const STATUSES = ["sending", "done", "failed", "canceled"];
const HIDDEN = ["author"];

// “Broadcasts”: the history of the messages sent to the event's people, on the platform panel's own page.
export function BroadcastHistory() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const source: BroadcastsSource<Broadcast["Audience"]> = {
        table: "event.broadcasts",
        scope: eventID,
        canSend: canManage,
        frame: "event-manage-settings event-table-bleed",
        lineAction: action => <><PageName>{t("ui.notif.broadcast.title")}</PageName>{action && <PageAction>{action}</PageAction>}</>,
        statuses: STATUSES,
        list: query => getEventBroadcastsPage(eventID, query),
        newHref: "/manage/notifications/broadcasts/new",
        detailHref: id => `/manage/notifications/broadcasts/${id}`,
        audienceLabel,
        poll: true,
        searchLabel: t("manage.broadcasts.search"),
        hidden: HIDDEN,
    };
    return <BroadcastsList source={source} />;
}

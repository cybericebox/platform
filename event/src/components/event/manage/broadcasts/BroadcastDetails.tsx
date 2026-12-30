"use client";

import {downloadedToast} from "@/components/ui/feedback";
import {useMemo} from "react";
import {ManageApiError} from "@/api/manage";
import {mailResultLabels} from "@/api/manageMail";
import {cancelEventBroadcast, exportEventBroadcastDeliveries, getEventBroadcast, getEventBroadcastDeliveries, type Broadcast} from "@/api/manageBroadcasts";
import {EmptyState} from "@/components/ui/EmptyState";
import {useT} from "@/i18n/useT"
import {BroadcastDetail, type BroadcastDetailSource, type DeliveryRow} from "@ui/notifications/broadcasts/BroadcastDetail";
import {useManager} from "../ManagerShell";
import {NotificationPreview} from "../notifications/NotificationPreview";
import {audienceLabel, broadcastSampleValues, inAppPreviewInput} from "./broadcastModel";
import "./broadcasts.css";

// One broadcast of the event, on the platform panel's own page.
export function BroadcastDetails({broadcastID}: {broadcastID: string}) {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const values = useMemo(() => broadcastSampleValues(event.Name), [event.Name]);

    function deliveryStatus(row: DeliveryRow & {DispatchStatus?: string}) {
        const status = row.TargetStatus || row.DispatchStatus;
        // Done with a note: deliberately not sent.
        if (status === "skipped" || status === "done" && row.Error) return {label: t("manage.broadcasts.skippedStatus"), tone: "neutral" as const};
        if (status === "done") return {label: mailResultLabels().done, tone: "ok" as const};
        if (status === "error") return {label: mailResultLabels().error, tone: "danger" as const};
        return {label: t("manage.mail.journal.pending"), tone: "neutral" as const};
    }

    const source: BroadcastDetailSource<Broadcast["Audience"], Broadcast> = {
        id: broadcastID,
        frame: "event-manage-settings ib-index",
        listHref: "/manage/notifications/broadcasts",
        load: () => getEventBroadcast(eventID, broadcastID),
        cancel: canManage ? () => cancelEventBroadcast(eventID, broadcastID) : undefined,
        deliveries: ({page, pageSize, status}) => getEventBroadcastDeliveries(eventID, broadcastID, page, pageSize, status),
        exportCsv: async status => {
            const url = URL.createObjectURL(await exportEventBroadcastDeliveries(eventID, broadcastID, status));
            const link = document.createElement("a");
            link.href = url;
            link.download = "deliveries.csv";
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(url);
            downloadedToast(t);
        },
        deliveryStatus,
        audienceLabel,
        missing: error => error instanceof ManageApiError && error.status === 404 ? <EmptyState picture="list" message={t("ui.notif.broadcast.notFound")} /> : null,
        preview: item => {
            const emailBody = Array.isArray(item.EmailBody) ? item.EmailBody as Array<{type: string}> : [];
            const email = item.Channels.includes("email") ? {NotificationType: "broadcast", Subject: item.Subject, Preheader: item.Preheader, Body: emailBody, Styling: (item.EmailStyling ?? {}) as Record<string, unknown>} : null;
            const inApp = item.Channels.includes("in_app");
            return <div className="event-broadcast-preview mb-6">
                {email || inApp
                    ? <NotificationPreview email={email ? {event, input: email, valid: true} : undefined} inApp={inApp ? {template: inAppPreviewInput(item), values} : undefined} />
                    : <EmptyState picture="list" message={t("manage.broadcasts.noMessage")} />}
            </div>;
        },
    };
    return <BroadcastDetail source={source} />;
}

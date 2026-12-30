"use client";

import { useT } from "@/i18n/useT"
import {useQuery} from "@tanstack/react-query";
import {getManageInAppTemplates} from "@/api/manageNotifications";
import {getManageNotificationSubscriptions, channelSignals} from "@/api/manageNotifications";
import {PageAction, PageName} from "@/components/event/manage/PageLine";
import {useManager} from "@/components/event/manage/ManagerShell";
import {TemplateList} from "@/components/event/manage/notifications/TemplateList";
import {CustomTemplateCreate, useCustomTemplates} from "@/components/event/manage/notifications/CustomTemplateCreate";
import {useSubscriptionToggle} from "@/components/event/manage/notifications/useSubscriptionToggle";

// “On site”: the in-app notifications of the event, like admin's template list.
export default function ManageNotificationsPage() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const subscriptions = useQuery({queryKey: ["event-manage-notification-subscriptions", eventID], queryFn: () => getManageNotificationSubscriptions(eventID), refetchOnWindowFocus: false});
    const templates = useQuery({queryKey: ["event-manage-in-app-templates", eventID], queryFn: () => getManageInAppTemplates(eventID), refetchOnWindowFocus: false});
    const custom = useCustomTemplates(eventID, "in_app");
    const rows = (subscriptions.data ?? []).filter(row => row.Channel === "in_app");

    const toggle = useSubscriptionToggle(eventID, canManage, {success: t("manage.notifications.showUpdated"), failure: t("manage.notifications.showError")});

    const state = subscriptions.isPending || templates.isPending || custom.query.isPending ? "loading" : subscriptions.isError || templates.isError || custom.query.isError ? "error" : "ready";
    return <div className="event-manage-settings ib-index event-table-bleed">
        <PageName>{t("manage.nav.notificationsOnSite")}</PageName>
        <PageAction><CustomTemplateCreate basePath="/manage/notifications/templates/site" canManage={canManage} /></PageAction>
        <TemplateList scope={`${eventID}:in_app`} title={t("manage.nav.notificationsOnSite")} state={state} onRetry={() => {void subscriptions.refetch(); void templates.refetch(); void custom.query.refetch();}} error={subscriptions.error ?? templates.error ?? custom.query.error} errorMessage={t("manage.notifications.loadError")} emptyMessage={t("manage.notifications.none")}
            signals={channelSignals(rows, "in_app")} rows={rows} templates={templates.data ?? []} basePath="/manage/notifications/templates/site" canManage={canManage} custom={custom.rows} onToggle={(signal, enabled) => toggle(signal, "in_app", enabled)} />
    </div>;
}

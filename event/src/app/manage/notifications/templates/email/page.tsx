"use client";

import { useT } from "@/i18n/useT"
import {useQuery} from "@tanstack/react-query";
import {getManageEmailTemplates} from "@/api/manageEmailTemplates";
import {getManageNotificationSubscriptions, channelSignals} from "@/api/manageNotifications";
import {PageAction, PageName} from "@/components/event/manage/PageLine";
import {useManager} from "@/components/event/manage/ManagerShell";
import {TemplateList} from "@/components/event/manage/notifications/TemplateList";
import {CustomTemplateCreate, useCustomTemplates} from "@/components/event/manage/notifications/CustomTemplateCreate";
import {useSubscriptionToggle} from "@/components/event/manage/notifications/useSubscriptionToggle";

// “Emails”: the emails of the event, like admin's template list.
export default function ManageEmailPage() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const subscriptions = useQuery({queryKey: ["event-manage-notification-subscriptions", eventID], queryFn: () => getManageNotificationSubscriptions(eventID), refetchOnWindowFocus: false});
    const templates = useQuery({queryKey: ["event-manage-email-templates", eventID], queryFn: () => getManageEmailTemplates(eventID), refetchOnWindowFocus: false});
    const custom = useCustomTemplates(eventID, "email");
    const rows = (subscriptions.data ?? []).filter(row => row.Channel === "email");

    const toggle = useSubscriptionToggle(eventID, canManage, {success: t("manage.email.sendUpdated"), failure: t("manage.email.sendError")});

    const state = subscriptions.isPending || templates.isPending || custom.query.isPending ? "loading" : subscriptions.isError || templates.isError || custom.query.isError ? "error" : "ready";
    return <div className="event-manage-settings ib-index event-table-bleed">
        <PageName>{t("manage.nav.emailTemplates")}</PageName>
        <PageAction><CustomTemplateCreate basePath="/manage/notifications/templates/email" canManage={canManage} /></PageAction>
        <TemplateList scope={`${eventID}:email`} title={t("manage.nav.emailTemplates")} state={state} onRetry={() => {void subscriptions.refetch(); void templates.refetch(); void custom.query.refetch();}} error={subscriptions.error ?? templates.error ?? custom.query.error} errorMessage={t("manage.email.loadError")} emptyMessage={t("manage.email.none")}
            signals={channelSignals(rows, "email")} rows={rows} templates={templates.data ?? []} basePath="/manage/notifications/templates/email" canManage={canManage} custom={custom.rows} onToggle={(signal, enabled) => toggle(signal, "email", enabled)} />
    </div>;
}

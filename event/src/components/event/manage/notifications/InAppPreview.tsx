"use client";

import { useT } from "@/i18n/useT"
import DOMPurify from "isomorphic-dompurify";
import type {ManageInAppTemplateInput} from "@/api/manageNotifications";
import {NotificationMessageCard} from "@/components/user-menus/NotificationCard";
import {NotificationPopIn} from "@/components/user-menus/NotificationPopIn";
import {popInDuration, safeHref} from "@/components/user-menus/inboxModel";
import {fillSamples} from "./notificationModel";

const hrefIsSafe = (value: string) => safeHref(value) !== null;

// A read-only preview of an in-app notification, drawn like the real ones: the
// row of the inbox list (text only, like the list shows it) and the pop-in
// banner (with its formatting and button), with the sample variable values.
export function InAppPreview({template, values, surface}: {template: ManageInAppTemplateInput; values: Record<string, string>; surface?: "inbox" | "toast"}) {
    const t = useT()
    const title = fillSamples(template.Title, values);
    const body = fillSamples(template.Body, values, true);
    const link = fillSamples(template.Link, values);
    const action = template.Actions.find(item => item.label && hrefIsSafe(item.href));
    const inboxAction = hrefIsSafe(link) && link.trim() ? t("inbox.open") : null;
    const seconds = popInDuration(template.AutoDismissMs) / 1000;
    return <div className="event-manage-notifications__stage">
        {surface !== "toast" && <div className="event-manage-notifications__stage-item">
            {!surface && <h3>{t("manage.notifications.previewInbox")}</h3>}
            <ul className="ib-head ib-head-list event-manage-notifications__inbox">
                <li><NotificationMessageCard icon={template.Icon} tone={template.Tone} accentColor={template.AccentColor} title={title} unread compact
                    body={body ? <span dangerouslySetInnerHTML={{__html: DOMPurify.sanitize(body, {ALLOWED_TAGS: [], ALLOWED_ATTR: []})}} /> : undefined}
                    timestamp={<span className="ib-head-list__meta">{t("manage.notifications.previewJustNow")}</span>}
                    actions={inboxAction ? <button type="button" tabIndex={-1}>{inboxAction}</button> : undefined} /></li>
            </ul>
        </div>}
        {surface !== "inbox" && <div className="event-manage-notifications__stage-item">
            {!surface && <h3>{t("manage.notifications.previewPopIn")}</h3>}
            <NotificationPopIn preview message={{ID: "preview", Title: title, Body: body, Icon: template.Icon, Tone: template.Tone, AccentColor: template.AccentColor,
                AutoDismissMs: template.AutoDismissMs, Actions: action ? [action] : []}} onClose={() => {}} onAction={() => {}} />
            <small>{t("manage.notifications.previewPopInTime", {seconds})}</small>
        </div>}
    </div>;
}

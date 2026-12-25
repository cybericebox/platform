import { useT } from "@/i18n/useT"
import type {ListStatus} from "./notificationModel";

const classes: Record<ListStatus, string> = {published: "ib-tag--ok", draft: "ib-tag--warn", unpublished: "", platform: ""};

// The status of a template as a tag: the event's own versions or the platform template.
export function TemplateStatusTag({status}: {status: ListStatus}) {
    const t = useT()
    return <span className={`ib-tag ${classes[status]}`.trim()}>{status === "platform" ? t("manage.notifications.platformTemplate") : t(`manage.notifications.status.${status}`)}</span>;
}

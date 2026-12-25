import { useT } from "@/i18n/useT"
import {EventTooltip} from "@/components/ui/EventTooltip";
import {agoText} from "@/components/event/labLive";
import {formatDateTime} from "@/utils/dateTime";

// A «last time» cell: how long ago, the exact time in a tooltip, “never” when it never happened.
export function LastActivity({at}: {at: string | null}) {
    const t = useT()
    if (!at) return <span className="event-manage-table__dim">{t("manage.participants.col.never")}</span>;
    return <EventTooltip content={formatDateTime(at)}>{id => <span aria-describedby={id}>{agoText(at)}</span>}</EventTooltip>;
}

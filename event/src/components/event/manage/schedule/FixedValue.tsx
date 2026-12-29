import {HoverTooltip} from "@ui/controls/hover-tooltip";
import {zoneLabel} from "@ui/ds/date-time-model";
import {getLocale} from "@/utils/language";

// What can no longer change: calm text, the reason on hover.
export function FixedValue({id, title, value, reason}: {id: string; title: string; value: string; reason: string}) {
    return <div className="event-manage-field event-time__fixed">
        <span className="event-time__label" id={`${id}-title`}>{title}</span>
        <HoverTooltip text={reason} describe tap>
            <span className="event-time__value" id={id} tabIndex={0} role="group" aria-labelledby={`${id}-title`}>{value}</span>
        </HoverTooltip>
    </div>;
}

export function fixedDate(value: string): string {
    if (!value) return "—";
    const at = new Date(value);
    return `${new Intl.DateTimeFormat(getLocale(), {day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"}).format(at)} ${zoneLabel(at).offset}`;
}

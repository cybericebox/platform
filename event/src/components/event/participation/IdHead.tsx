import type {ReactNode} from "react";
import {useT} from "@/i18n/useT";
import {tPlural} from "@/i18n/t";
import {countdownParts} from "@/utils/eventCountdown";
import {shortTime} from "./participationStatsModel";

// Who this is and, at the other end of the line, how far they got; before the start the time left stands there.
export type Fact = [key: string, value: string, label: string];

export function IdHead({label, name, sub, facts = [], startsAt, now, finished = false, line = false, children}: {
    label: string; name: ReactNode; sub?: ReactNode; facts?: Fact[]; startsAt?: string; now: number; finished?: boolean;
    // One line: each figure beside its words, on the middle line of the name, at the right edge.
    line?: boolean;
    // What stands under the name: a pseudonym note, a report of the server.
    children?: ReactNode;
}) {
    const t = useT()
    let shown = facts;
    if (startsAt && Date.parse(startsAt) > now) {
        const left = countdownParts(Date.parse(startsAt), now);
        const clock = [left.hours, left.minutes].map(value => String(value).padStart(2, "0")).join(":");
        shown = [["start", left.days ? `${left.days} ${tPlural("content.countdown.days", left.days)} ${clock}` : clock, t("participation.my.untilStart", {date: shortTime(startsAt)})]];
    }
    return <section className={line ? "event-pp-card event-pp-id is-line" : "event-pp-card event-pp-id"} aria-label={label}>
        <div className="event-pp-id__who">
            <div className="event-pp-title">{name}{finished && <span className="ib-tag">{t("countdown.finished")}</span>}</div>
            {sub && <p className="event-pp-facts">{sub}</p>}
            {children}
        </div>
        {shown.length > 0 && <dl className="event-pp-numbers">{shown.map(([key, value, text]) => <div key={key}><dt>{text}</dt><dd>{value}</dd></div>)}</dl>}
    </section>;
}

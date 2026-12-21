"use client";

import {useState} from "react";
import {keepPreviousData, useQuery} from "@tanstack/react-query";
import {getPeopleJournal} from "@/api/managePeople";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {EmptyState} from "@/components/ui/EmptyState";
import {t} from "@/i18n/t";
import {formatDateTime, zoneOffset} from "@/utils/dateTime";
import {useManager} from "../ManagerShell";

const actionKey = (action: string) => `manage.people.log.action.${action}`;

// What happened, in words: the action's own line when the catalog has it, else the action code itself.
function actionText(action: string, label: string): string {
    const text = t(actionKey(action), {object: label});
    return text === actionKey(action) ? `${action}${label ? `: ${label}` : ""}` : text;
}

// The log of the organisers' actions about people and teams (the event journal): who, when, what. Read-only: an action is
// corrected by the opposite action, which is logged too.
export function PeopleJournal({teamMode}: {teamMode: boolean}) {
    const {event} = useManager();
    const [objectType, setObjectType] = useState<"participant" | "team">("participant");
    const [cursors, setCursors] = useState<(string | null)[]>([null]);
    const cursor = cursors[cursors.length - 1];
    const query = useQuery({
        queryKey: ["event-people-journal", event.EventID, objectType, cursor],
        queryFn: () => getPeopleJournal(event.EventID, objectType, cursor),
        refetchOnWindowFocus: false, placeholderData: keepPreviousData, retry: false,
    });
    const items = query.data?.Items ?? [];
    return <div className="people-journal">
        {teamMode && <div className="people-tools"><div className="ib-seg" role="group" aria-label={t("manage.people.log.kind")}>
            {(["participant", "team"] as const).map(name => <button key={name} type="button" aria-pressed={objectType === name} onClick={() => {setObjectType(name); setCursors([null]);}}>{t(`manage.people.log.kind.${name}`)}</button>)}
        </div></div>}
        <div className="people-box" aria-busy={query.isFetching}>
            {query.isPending ? <div className="people-fill"><EventLoading event={event} compact label={t("manage.people.log.loading")} /></div>
                : query.isError && !query.data ? <div className="people-fill"><EventLoadError message={t("manage.people.log.loadError")} onRetry={() => void query.refetch()} error={query.error} compact /></div>
                    : items.length === 0 ? <div className="people-fill"><EmptyState message={t("manage.people.log.empty")} compact /></div>
                        : <table className="people-table">
                            <thead><tr>
                                <th scope="col">{t("manage.people.log.col.time", {zone: zoneOffset()})}</th>
                                <th scope="col">{t("manage.people.log.col.who")}</th>
                                <th scope="col">{t("manage.people.log.col.what")}</th>
                            </tr></thead>
                            <tbody>{items.map(entry => <tr key={entry.ID}>
                                <td className="people-nowrap">{formatDateTime(entry.At)}</td>
                                <td className="people-nowrap">{entry.ActorName || t("manage.people.log.system")}</td>
                                <td>{actionText(entry.Action, entry.ObjectLabel)}{entry.Reason ? <small>{entry.Reason}</small> : null}</td>
                            </tr>)}</tbody>
                        </table>}
        </div>
        {(cursors.length > 1 || query.data?.NextCursor) && <div className="people-pager">
            <button className="ib-btn ib-btn--sm" type="button" disabled={cursors.length < 2} onClick={() => setCursors(list => list.slice(0, -1))}>{t("manage.people.log.prev")}</button>
            <button className="ib-btn ib-btn--sm" type="button" disabled={!query.data?.NextCursor} onClick={() => query.data?.NextCursor && setCursors(list => [...list, query.data!.NextCursor])}>{t("manage.people.log.next")}</button>
        </div>}
    </div>;
}

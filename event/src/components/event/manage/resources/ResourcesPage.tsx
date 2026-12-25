"use client";

import { useT } from "@/i18n/useT"
import {useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useEffect} from "react";
import {useQuery} from "@tanstack/react-query";
import {AlertTriangle} from "lucide-react";
import {getManageResources, type ChangeStatus, type ResourceChange} from "@/api/manageResources";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EmptyState} from "@/components/ui/EmptyState";
import {t} from "@/i18n/t";
import {formatDateTime} from "@/utils/dateTime";
import {ChangeRequestDialog} from "./ChangeRequestDialog";
import {ResourceObservationFacts} from "./ResourceObservationFacts";
import {formatGB, shortageBytes} from "./resourcesModel";
import {TableEmptyBody} from "../TableEmptyBody";
import "./resources.css";

const STATUS_TONE: Record<ChangeStatus, string> = {pending: "ib-tag--warn", approved: "ib-tag--ok", rejected: "ib-tag--danger"};

// What a request asks for, as one line: “size 8 GB · valid until …”.
function changeSummary(change: ResourceChange): string {
    const parts: string[] = [];
    if (change.Size) parts.push(t("manage.resources.history.size", {value: formatGB(change.Size.MemoryBytes)}));
    if (change.Dynamic) parts.push(t("manage.resources.history.dynamic", {value: formatGB(change.Dynamic.MemoryBytes)}));
    if (change.WindowStart) parts.push(t("manage.resources.history.from", {value: formatDateTime(change.WindowStart)}));
    if (change.WindowEnd) parts.push(t("manage.resources.history.to", {value: formatDateTime(change.WindowEnd)}));
    return parts.join(" · ");
}

export function ResourcesPage() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const query = useQuery({queryKey: ["event-management-resources", eventID], queryFn: () => getManageResources(eventID), refetchInterval: 30_000, refetchOnWindowFocus: false, placeholderData: previous => previous});
    const [requesting, setRequesting] = useSessionDraftState("resource-request-open", false, {dirty: () => false});

    // The task picker links here with ?request=1 when it hits «not enough reserved».
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only address, unknown on the server
        if (new URLSearchParams(window.location.search).get("request") === "1") setRequesting(true);
    }, [setRequesting]);

    // One request at a time: the server refuses a second while one is reviewed.
    const pending = !!query.data?.Changes.some(change => change.Status === "pending");
    const heading = <header className="event-manage-heading"><div><h1>{t("manage.resources.title")}</h1><p>{t("manage.resources.subtitle")}</p></div>
        {canManage && query.data?.Reserved && <div className="event-manage-heading__actions">
            {pending && <span className="event-resources__pending" id="resources-pending">{t("manage.resources.pendingRequest")}</span>}
            <button className="ib-btn ib-btn--primary" type="button" disabled={pending} aria-describedby={pending ? "resources-pending" : undefined} onClick={() => setRequesting(true)}>{t("manage.resources.requestChange")}</button>
        </div>}
    </header>;
    if (query.isPending) return <EventLoading event={event} label={t("manage.resources.loading")} />;
    if (query.isError && !query.data) return <EventLoadError message={t("manage.resources.loadFailed")} error={query.error} onRetry={() => void query.refetch()} />;
    const resources = query.data;
    if (!resources) return <EventLoading event={event} label={t("manage.resources.loading")} />;

    return <div className="event-manage-settings event-resources">
        {heading}
        {!resources.Reserved ? <section className="event-manage-section"><EmptyState picture="cards" message={t("manage.resources.notReserved")} /></section> : <>
            {!resources.Covered && <div className="event-manage-notice" role="status"><AlertTriangle size={18} aria-hidden="true" />{t("manage.resources.notCovered")}</div>}
            {shortageBytes(resources) > 0 && <div className="event-manage-notice" role="status" data-testid="resources-shortage"><AlertTriangle size={18} aria-hidden="true" />{t("manage.resources.shortage", {value: formatGB(shortageBytes(resources))})}</div>}
            <dl className="event-resources__facts">
                <div><dt>{t("manage.resources.validUntil")}</dt><dd>{resources.To ? formatDateTime(resources.To) : "—"}</dd></div>
                <div><dt>{t("manage.resources.allocated")}</dt><dd>{formatGB(resources.Allocated.MemoryBytes)}</dd></div>
                <div><dt>{t("manage.resources.inUse")}</dt><dd>{formatGB(resources.InUse.MemoryBytes)}</dd></div>
                <div><dt>{t("manage.resources.free")}</dt><dd>{formatGB(resources.Free.MemoryBytes)}</dd></div>
            </dl>
            <ResourceObservationFacts observation={resources.Observation ?? null} stale={query.isError} />
            <section className="event-manage-section">
                <div className="event-manage-section__head"><h2>{t("manage.resources.history.title")}</h2></div>
                <div className="event-participants-table" role="region" tabIndex={0} aria-label={t("manage.resources.history.title")}><table>
                    <thead><tr><th scope="col">{t("manage.resources.history.requested")}</th><th scope="col">{t("manage.resources.history.change")}</th><th scope="col">{t("manage.resources.history.reason")}</th><th scope="col">{t("manage.resources.history.status")}</th></tr></thead>
                    {resources.Changes.length === 0 ? <TableEmptyBody colSpan={4} message={t("manage.resources.history.empty")} /> : <tbody>{resources.Changes.map(change => <tr key={change.ID}>
                        <td className="event-participants-table__dim">{formatDateTime(change.RequestedAt)}</td>
                        <td>{changeSummary(change)}</td>
                        <td>{change.Reason}</td>
                        <td><span className={`ib-tag ib-tag--sm ${STATUS_TONE[change.Status]}`}>{t(`manage.resources.status.${change.Status}`)}</span>
                            {change.DecidedAt && <small className="event-participants-table__dim event-resources__decision"><time dateTime={change.DecidedAt}>{formatDateTime(change.DecidedAt)}</time></small>}
                            {change.DecisionNote && <small className="event-participants-table__dim event-resources__decision">{change.DecisionNote}</small>}</td>
                    </tr>)}</tbody>}
                </table></div>
            </section>
        </>}
        <ChangeRequestDialog eventID={eventID} allocated={resources.Allocated} to={resources.To} open={requesting} onClose={() => setRequesting(false)} onSent={() => void query.refetch()} />
    </div>;
}

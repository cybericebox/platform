"use client";

import { useT } from "@/i18n/useT"
import {useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useEffect, useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {IndexTable} from "@ui/table/IndexTable";
import {useIndexList, type ColumnDef} from "@ui/table/useIndexList";
import {localPage, matchChoice, type LocalSpec} from "@ui/table/localList";
import type {FilterDef} from "@ui/table/filters";
import {Details} from "@ui/page/Details";
import {AlertTriangle} from "lucide-react";
import {getManageResources, type ChangeStatus, type ManageResources, type ResourceChange} from "@/api/manageResources";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EmptyState} from "@/components/ui/EmptyState";
import {ExportMenu, saveList} from "../ExportMenu";
import {zoneOffset} from "@/utils/dateTime";
import {t} from "@/i18n/t";
import {shortDateTime} from "@ui/table/shortDate";
import {LiveStatus} from "../LiveStatus";
import {PageAction, PageName} from "../PageLine";
import {ChangeRequestDialog} from "./ChangeRequestDialog";
import {formatGB, shortageBytes} from "./resourcesModel";
import "../journal.css";
import "./resources.css";

const STATUS_TONE: Record<ChangeStatus, string> = {pending: "ib-tag--warn", approved: "ib-tag--ok", rejected: "ib-tag--danger"};

// A number of the reserve says what it measures.
const memoryText = (bytes: number) => t("manage.resources.memory", {value: formatGB(bytes)});
const shortText = (value: string) => shortDateTime(new Date(value));

// What a request asks for, as one line: “size 8 GB · valid until …”.
function changeSummary(change: ResourceChange): string {
    const parts: string[] = [];
    if (change.Size) parts.push(t("manage.resources.history.size", {value: memoryText(change.Size.MemoryBytes)}));
    if (change.Dynamic) parts.push(t("manage.resources.history.dynamic", {value: memoryText(change.Dynamic.MemoryBytes)}));
    if (change.WindowStart) parts.push(t("manage.resources.history.from", {value: shortText(change.WindowStart)}));
    if (change.WindowEnd) parts.push(t("manage.resources.history.to", {value: shortText(change.WindowEnd)}));
    return parts.join(" · ");
}

const STATUSES: ChangeStatus[] = ["pending", "approved", "rejected"];
const statusLabel = (status: ChangeStatus) => t(`manage.resources.status.${status}`);
function StatusTag({status}: {status: ChangeStatus}) {
    return <span className={`ib-tag ib-tag--sm ${STATUS_TONE[status]}`}>{statusLabel(status)}</span>;
}

// The requests of the event in the panel's table: they arrive whole, so they are searched, filtered and paged here.
function History({eventID, changes, live, action}: {eventID: string; changes: ResourceChange[]; /** The live sign and the page's one button: before the «⋯». */ live: React.ReactNode; action: React.ReactNode}) {
    const t = useT()
    const queryClient = useQueryClient();
    const key = ["event-management-resources", eventID];
    const [chosenID, setChosenID] = useState<string | null>(null);
    const columns: ColumnDef<ResourceChange>[] = [
        {key: "requested", label: t("manage.resources.history.requestedAt", {zone: zoneOffset()}), sort: "requested", firstDesc: true, width: 190, beside: true,
            text: change => shortText(change.RequestedAt), cell: change => <button className="event-journal__open" type="button" onClick={() => setChosenID(change.ID)}><time dateTime={change.RequestedAt}>{shortText(change.RequestedAt)}</time></button>},
        {key: "change", label: t("manage.resources.history.change"), width: 320, phone: "line", text: changeSummary, cell: change => changeSummary(change)},
        {key: "reason", label: t("manage.resources.history.reason"), width: 260, phone: "line", text: change => change.Reason, cell: change => change.Reason || "—"},
        {key: "status", label: t("manage.resources.history.status"), sort: "status", width: 160, beside: true, phone: "end", text: change => statusLabel(change.Status), cell: change => <StatusTag status={change.Status} />},
    ];
    const defs: FilterDef[] = [{key: "status", label: t("manage.resources.history.status"), type: "choice", ops: ["in"], uncounted: true, options: STATUSES.map(value => ({value, label: statusLabel(value)}))}];
    const spec: LocalSpec<ResourceChange> = {
        search: change => `${change.Reason} ${change.DecisionNote ?? ""} ${changeSummary(change)}`,
        sort: {requested: change => Date.parse(change.RequestedAt), status: change => STATUSES.indexOf(change.Status)},
        match: {status: (change, cond) => matchChoice([change.Status], cond)},
    };
    const list = useIndexList<ResourceChange>({
        table: "event.resources", scope: eventID, columns, identity: "requested", defs, defaultSort: {key: "requested", dir: "desc"}, rowId: change => change.ID,
        fetch: async request => localPage(queryClient.getQueryData<ManageResources>(key)?.Changes ?? changes, request, spec),
    });
    const updated = queryClient.getQueryState(key)?.dataUpdatedAt;
    const {reload} = list;
    useEffect(() => {if (updated) reload();}, [updated]); // eslint-disable-line react-hooks/exhaustive-deps
    const chosen = changes.find(change => change.ID === chosenID) ?? null;
    return <>
        <PageAction>{live}{action}<ExportMenu run={() => saveList(list, columns, "resources")} disabled={changes.length === 0} /></PageAction>
        <IndexTable<ResourceChange> bare list={list} columns={columns} identity="requested" title={t("manage.resources.history.title")} rowId={change => change.ID}
            rowLabel={change => shortText(change.RequestedAt)} defs={defs} searchLabel={t("manage.resources.history.search")} emptyLabel={t("manage.resources.history.emptyFiltered")}
            emptyInitialLabel={t("manage.resources.history.empty")} errorLabel={t("manage.resources.loadFailed")} actionsLabel={t("manage.labs.column.actions")}
            onRowClick={change => setChosenID(change.ID)} current={chosen?.ID} details={chosen ? <Details key={chosen.ID} title={t("manage.resources.history.request")} meta={shortText(chosen.RequestedAt)} onClose={() => setChosenID(null)}>
                <dl className="event-resources__request">
                    <div><dt>{t("manage.resources.history.status")}</dt><dd><StatusTag status={chosen.Status} /></dd></div>
                    <div><dt>{t("manage.resources.history.change")}</dt><dd>{changeSummary(chosen)}</dd></div>
                    <div><dt>{t("manage.resources.history.reason")}</dt><dd>{chosen.Reason || "—"}</dd></div>
                    {chosen.DecidedAt && <div><dt>{t("manage.resources.history.decided")}</dt><dd><time dateTime={chosen.DecidedAt}>{shortText(chosen.DecidedAt)}</time></dd></div>}
                    {chosen.DecisionNote && <div><dt>{t("manage.resources.history.note")}</dt><dd className="event-resources__decision">{chosen.DecisionNote}</dd></div>}
                </dl>
            </Details> : null} />
    </>;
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
    const heading = <>
        <PageName>{t("manage.resources.title")}</PageName>
    </>;
    if (query.isPending) return <EventLoading event={event} label={t("manage.resources.loading")} />;
    if (query.isError && !query.data) return <EventLoadError message={t("manage.resources.loadFailed")} error={query.error} onRetry={() => void query.refetch()} />;
    const resources = query.data;
    if (!resources) return <EventLoading event={event} label={t("manage.resources.loading")} />;

    return <div className="event-manage-settings event-resources ib-index event-table-bleed">
        {heading}
        {!resources.Reserved ? <section className="event-manage-section event-empty-page"><EmptyState picture="cards" message={t("manage.resources.notReserved")} /></section> : <>
            {!resources.Covered && <div className="event-manage-notice" role="status"><AlertTriangle size={18} aria-hidden="true" />{t("manage.resources.notCovered")}</div>}
            {shortageBytes(resources) > 0 && <div className="event-manage-notice" role="status" data-testid="resources-shortage"><AlertTriangle size={18} aria-hidden="true" />{t("manage.resources.shortage", {value: formatGB(shortageBytes(resources))})}</div>}
            <dl className="event-resources__facts">
                <div><dt>{t("manage.resources.validUntil")}</dt><dd>{resources.To ? shortText(resources.To) : "—"}</dd></div>
                <div><dt>{t("manage.resources.allocated")}</dt><dd>{memoryText(resources.Allocated.MemoryBytes)}</dd></div>
                <div><dt>{t("manage.resources.inUse")}</dt><dd>{memoryText(resources.InUse.MemoryBytes)}</dd></div>
                <div><dt>{t("manage.resources.free")}</dt><dd>{memoryText(resources.Free.MemoryBytes)}</dd></div>
            </dl>
            <History eventID={eventID} changes={resources.Changes} live={<LiveStatus freshness={{kind: "polling", seconds: 30, failing: query.isError}} updatedAt={query.dataUpdatedAt} />} action={canManage && <>
                {pending && <span className="event-resources__pending" id="resources-pending">{t("manage.resources.pendingRequest")}</span>}
                <button className="ib-btn ib-btn--primary" type="button" disabled={pending} aria-describedby={pending ? "resources-pending" : undefined} onClick={() => setRequesting(true)}>{t("manage.resources.requestChange")}</button>
            </>} />
        </>}
        <ChangeRequestDialog eventID={eventID} allocated={resources.Allocated} to={resources.To} open={requesting} onClose={() => setRequesting(false)} onSent={() => void query.refetch()} />
    </div>;
}

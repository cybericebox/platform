"use client";

import { useT } from "@/i18n/useT"
import Link from "next/link";
import {keepPreviousData, useInfiniteQuery, useQuery} from "@tanstack/react-query";
import {ArrowLeft} from "lucide-react";
import {mailResultLabels} from "@/api/manageMail";
import {getEventBroadcast, getEventBroadcastDeliveries, type BroadcastDelivery} from "@/api/manageBroadcasts";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EmptyState} from "@/components/ui/EmptyState";
import {t} from "@/i18n/t";
import {useManager} from "../ManagerShell";
import {ManageTable} from "../ManageTable";
import {NotificationPreview} from "../notifications/NotificationPreview";
import {audienceLabel, broadcastRefreshMs, broadcastSampleValues, broadcastTitle, channelLabel, channelsLabel, inAppPreviewInput} from "./broadcastModel";
import {BroadcastStatus, formatBroadcastTime} from "./BroadcastHistory";
import "./broadcasts.css";
import {zoneOffset} from "@/utils/dateTime";

const PAGE = 50;

function deliveryStatus(delivery: BroadcastDelivery): {label: string; className: string} {
    const status = delivery.TargetStatus || delivery.DispatchStatus;
    // Done with a note: deliberately not sent.
    if (status === "done" && delivery.Error) return {label: t("manage.broadcasts.skippedStatus"), className: "is-1"};
    if (status === "done") return {label: mailResultLabels().done, className: "is-2"};
    if (status === "error") return {label: mailResultLabels().error, className: "is-3"};
    return {label: t("manage.mail.journal.pending"), className: "is-1"};
}

// One broadcast: the facts, the message as it was sent and every recipient with
// the outcome, failures first.
export function BroadcastDetails({broadcastID}: {broadcastID: string}) {
    const t = useT()
    const {event} = useManager();
    const eventID = event.EventID;
    const broadcast = useQuery({
        queryKey: ["event-manage-broadcast", eventID, broadcastID], queryFn: () => getEventBroadcast(eventID, broadcastID),
        refetchOnWindowFocus: false, retry: false,
        // While it is still going out the counters move.
        refetchInterval: query => query.state.data ? broadcastRefreshMs(query.state.data) : false,
    });
    const deliveries = useInfiniteQuery({
        queryKey: ["event-manage-broadcast-deliveries", eventID, broadcastID, broadcast.data?.Status, broadcast.data?.SentCount, broadcast.data?.FailedCount, broadcast.data?.SkippedCount],
        // A new count keeps the rows on screen until the new ones arrive.
        placeholderData: keepPreviousData,
        enabled: !!broadcast.data, refetchOnWindowFocus: false, retry: false, initialPageParam: 1,
        queryFn: ({pageParam}) => getEventBroadcastDeliveries(eventID, broadcastID, pageParam, PAGE),
        getNextPageParam: (last, all) => last.Items.length > 0 && all.reduce((sum, page) => sum + page.Items.length, 0) < last.Total ? all.length + 1 : undefined,
    });
    const back = <Link className="event-template-header__back" href="/manage/broadcasts"><ArrowLeft size={15} aria-hidden="true" /> {t("manage.broadcasts.title")}</Link>;

    if (broadcast.isPending) return <EventLoading event={event} label={t("manage.broadcasts.detailsLoading")} />;
    if (broadcast.isError) return <div className="event-manage-settings">{back}<EventLoadError message={t("manage.broadcasts.detailsError")} error={broadcast.error} onRetry={() => void broadcast.refetch()} /></div>;

    const item = broadcast.data;
    const rows = (deliveries.data?.pages ?? []).flatMap(page => page.Items);
    const state = deliveries.isPending ? "loading" : deliveries.isError && rows.length === 0 ? "error" : rows.length === 0 ? "empty" : "ready";
    const emailBody = Array.isArray(item.EmailBody) ? item.EmailBody as Array<{type: string}> : [];
    const emailInput = item.Channels.includes("email") ? {NotificationType: "broadcast", Subject: item.Subject, Preheader: item.Preheader, Body: emailBody, Styling: (item.EmailStyling ?? {}) as Record<string, unknown>} : null;
    return <div className="event-manage-settings event-template-page">
        <div className="event-template-header">
            {back}
            <div className="event-template-header__title"><h1>{broadcastTitle(item)}</h1><BroadcastStatus status={item.Status} /></div>
        </div>
        <dl className="event-broadcast-facts">
            <div><dt>{t("manage.broadcasts.col.channels")}</dt><dd>{channelsLabel(item.Channels)}</dd></div>
            <div><dt>{t("manage.broadcasts.col.audience")}</dt><dd>{audienceLabel(item.Audience)}</dd></div>
            <div><dt>{t("manage.broadcasts.col.recipients")}</dt><dd>{item.RecipientCount}</dd></div>
            <div><dt>{t("manage.broadcasts.col.sent")}</dt><dd>{item.SentCount}{item.SkippedCount > 0 && <small className="event-broadcast-skipped">{t("manage.broadcasts.skipped", {count: item.SkippedCount})}</small>}</dd></div>
            <div><dt>{t("manage.broadcasts.col.failed")}</dt><dd>{item.FailedCount}</dd></div>
            <div><dt>{t("manage.broadcasts.col.author")}</dt><dd>{item.CreatedByName || "—"}</dd></div>
            <div><dt>{t("manage.broadcasts.col.date", {zone: zoneOffset()})}</dt><dd><time dateTime={item.CreatedAt}>{formatBroadcastTime(item.CreatedAt)}</time></dd></div>
            {item.FinishedAt && <div><dt>{t("manage.broadcasts.finished")}</dt><dd><time dateTime={item.FinishedAt}>{formatBroadcastTime(item.FinishedAt)}</time></dd></div>}
        </dl>
        <div className="event-template-grid event-broadcast-details-grid">
            <div className="event-template-grid__fields event-broadcast-details">
                <section className="event-broadcast-section">
                    <h2>{t("manage.broadcasts.deliveries")}</h2>
                    <div className="event-broadcast-deliveries">
                        <ManageTable emptyPicture="table" cards event={event} state={state} busy={deliveries.isFetchingNextPage} loadingLabel={t("manage.broadcasts.deliveriesLoading")} emptyMessage={t("manage.broadcasts.deliveriesEmpty")}
                            errorMessage={t("manage.broadcasts.deliveriesError")} onRetry={() => void deliveries.refetch()} error={deliveries.error}
                            head={<tr>
                                <th scope="col">{t("manage.mail.journal.col.recipient")}</th>
                                <th scope="col">{t("manage.mail.journal.channel")}</th>
                                <th scope="col">{t("manage.mail.journal.col.status")}</th>
                            </tr>}
                            footer={deliveries.hasNextPage ? <div className="event-manage-table__footer"><div className="event-manage-table__pager">
                                <button className="ib-btn ib-btn--sm" type="button" disabled={deliveries.isFetchingNextPage} onClick={() => void deliveries.fetchNextPage()}>{t("manage.broadcasts.picker.more")}</button>
                            </div></div> : undefined}>
                            <tbody>{rows.map((row, index) => {
                                const status = deliveryStatus(row);
                                return <tr key={`${row.DispatchID}:${row.Channel}:${index}`}>
                                    <td>{row.RecipientEmail || <span className="event-manage-table__dim">—</span>}</td>
                                    <td>{channelLabel(row.Channel)}</td>
                                    <td><div className="event-participants-table__person">
                                        <span className={`event-manage-participants__status ${status.className}`}>{status.label}</span>
                                        {row.Error && <small className={(row.TargetStatus || row.DispatchStatus) === "done" ? "event-manage-table__dim" : "event-manage-mail__error"}>{row.Error}</small>}
                                    </div></td>
                                </tr>;
                            })}</tbody>
                        </ManageTable>
                    </div>
                </section>
            </div>
            <div className="event-template-grid__preview event-broadcast-preview">
                <NotificationPreview email={emailInput ? {event, input: emailInput, valid: true} : undefined}
                    inApp={item.Channels.includes("in_app") ? {template: inAppPreviewInput(item), values: broadcastSampleValues(event.Name)} : undefined} />
                {!emailInput && !item.Channels.includes("in_app") && <EmptyState picture="list" message={t("manage.broadcasts.noMessage")} />}
            </div>
        </div>
    </div>;
}

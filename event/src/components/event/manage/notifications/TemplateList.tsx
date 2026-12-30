"use client";

import {useEffect, useMemo, useRef, type ReactNode} from "react";
import Link from "next/link";
import {useT} from "@/i18n/useT";
import {zoneOffset} from "@/utils/dateTime";
import {signalLabel, type ManageNotificationSubscription} from "@/api/manageNotifications";
import type {BroadcastTemplateRecord} from "@/api/manageBroadcastTemplates";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {IndexTable} from "@ui/table/IndexTable";
import {templateColumns} from "@ui/templates/list/columns";
import {shortDateTime} from "@ui/table/shortDate";
import type {FilterDef} from "@ui/table/filters";
import {localFacets, localPage, matchChoice, type LocalSpec} from "@ui/table/localList";
import {useIndexList, type ColumnDef} from "@ui/table/useIndexList";
import {channelsLabel} from "../broadcasts/broadcastModel";
import {listStatus, orderedVersions, type ListStatus} from "./notificationModel";
import {TemplateStatusTag} from "./TemplateStatusTag";
import {ManageFieldHelp} from "../ManageFieldLabel";

type ListedTemplate = {ID: string; NotificationType: string; Status: "draft" | "published" | "unpublished"; UpdatedAt: string; Source: "platform" | "event"};

type Row = {
    id: string;
    order: number;
    name: string;
    hint?: ReactNode;
    description: string;
    href: string;
    kind: "triggered" | "custom";
    status: ListStatus | null;
    draftPending: boolean;
    versions: number;
    updatedAt: string;
    signal: string;
    subscription?: ManageNotificationSubscription;
};

const COLUMNS = [{key: "name", width: 360}, {key: "kind", width: 150}, {key: "status", width: 240}, {key: "updated", width: 180}, {key: "send", width: 120}] as const;
const STATUSES = ["platform", "published", "draft", "unpublished"] as const;

// The list of an event's templates of one channel. Two kinds share it: triggered templates (a row per signal with
// the on/off switch of sending it) and the custom templates of this channel (saved messages for broadcasts, not
// bound to any action). Only what differs from the platform template is marked. A row opens its template page.
export function TemplateList({scope, title, state, onRetry, error, errorMessage, emptyMessage, signals, rows, templates, basePath, canManage, onToggle, custom = []}: {
    scope: string;
    title: string;
    state: "loading" | "error" | "ready";
    onRetry: () => void;
    error?: unknown;
    errorMessage: string;
    emptyMessage: string;
    signals: string[];
    rows: ManageNotificationSubscription[];
    templates: ListedTemplate[];
    basePath: string;
    canManage: boolean;
    onToggle: (signal: string, enabled: boolean) => void;
    custom?: BroadcastTemplateRecord[];
}) {
    const t = useT()
    const items: Row[] = [
        ...signals.map((signal, order): Row => {
            const label = signalLabel(signal);
            const versions = orderedVersions(templates, signal);
            const {status, draftPending} = listStatus(versions);
            const effective = versions.find(item => item.Source === "event" && item.Status === status) ?? versions[0];
            return {
                id: signal, order, name: label.title, description: label.description ?? "", hint: label.description ? <ManageFieldHelp title={label.title} help={label.description} /> : null, href: `${basePath}/${encodeURIComponent(signal)}`, kind: "triggered",
                status, draftPending, versions: versions.filter(item => item.Source === "event").length,
                updatedAt: effective?.Source === "event" ? effective.UpdatedAt : "", signal, subscription: rows.find(item => item.SignalType === signal),
            };
        }),
        ...custom.map((item, index): Row => ({
            id: `custom:${item.ID}`, order: signals.length + index, name: item.Name, description: t("manage.customTemplates.channels", {channels: channelsLabel(item.Channels)}),
            href: `${basePath}/custom/${encodeURIComponent(item.ID)}`, kind: "custom", status: null, draftPending: false, versions: 0, updatedAt: item.UpdatedAt, signal: "",
        })),
    ];

    const spec: LocalSpec<Row> = {
        search: row => `${row.name} ${row.signal}`,
        sort: {order: row => row.order, name: row => row.name, kind: row => row.kind, status: row => row.status ?? "", updated: row => row.updatedAt},
        match: {kind: (row, cond) => matchChoice([row.kind], cond), status: (row, cond) => matchChoice(row.status ? [row.status] : [], cond)},
    };
    const defs = useMemo<FilterDef[]>(() => [
        {key: "kind", label: t("manage.customTemplates.col.kind"), type: "choice", ops: ["in"], options: (["triggered", "custom"] as const).map(value => ({value, label: t(`manage.customTemplates.kind.${value}`)}))},
        {key: "status", label: t("manage.notifications.list.colStatus"), type: "choice", ops: ["in"], options: STATUSES.map(value => ({value, label: value === "platform" ? t("manage.notifications.platformTemplate") : t(`manage.notifications.status.${value}`)}))},
    ], [t]);

    // The rows come from the page's queries: the table reads what is held now, and again whenever it changes.
    const held = useRef({state, error, items, spec});
    useEffect(() => {held.current = {state, error, items, spec};});
    const list = useIndexList<Row>({
        table: "event.message-templates", scope, columns: COLUMNS, identity: "name", defs, defaultSort: {key: "order", dir: "asc"}, rowId: row => row.id,
        fetch: async request => {
            const now = held.current;
            if (now.state === "loading") return new Promise<never>(() => undefined);
            if (now.state === "error") throw now.error;
            return localPage(now.items, request, now.spec);
        },
    });
    // The "?" is an element: it says nothing of the data.
    const signature = JSON.stringify([state, items], (key, value) => key === "hint" ? undefined : value);
    const {reload} = list;
    const read = useRef(signature);
    useEffect(() => {
        if (read.current === signature) return;
        read.current = signature;
        reload();
    }, [signature, reload]);

    const columns: ColumnDef<Row>[] = [
        ...templateColumns<Row>({
            labels: {template: t("manage.customTemplates.col.template"), kind: t("manage.customTemplates.col.kind"), status: t("manage.notifications.list.colStatus"), updated: t("manage.notifications.list.colUpdated", {zone: zoneOffset()})},
            kindLabel: kind => t(`manage.customTemplates.kind.${kind}`),
            date: value => shortDateTime(value),
            status: row => {
                const changed = row.status && row.status !== "platform";
                if (!changed && row.versions < 2) return <span className="text-(--ib-dim)">{row.kind === "custom" ? row.description : t("manage.notifications.list.standard")}</span>;
                return <span className="flex flex-wrap items-center gap-2">
                    {changed && <TemplateStatusTag status={row.status!} />}
                    {row.draftPending && <span className="ib-tag ib-tag--warn">{t("manage.notifications.list.draftPending")}</span>}
                    {row.versions > 1 && <Link className="ib-link" href={row.href}>{t("manage.notifications.list.versions", {count: row.versions})}</Link>}
                </span>;
            },
        }),
        {key: "send", label: t("manage.notifications.list.colSend"), width: 120, phone: "end", cell: row => row.subscription
            ? <EventSwitch checked={row.subscription.Enabled} disabled={!canManage || row.subscription.Required} ariaLabel={t("manage.notifications.switchLabel", {title: row.name})} onCheckedChange={checked => onToggle(row.signal, checked)} />
            : <span className="text-(--ib-dim)">—</span>},
    ];

    return <IndexTable<Row> bare picture="list"
        list={{...list, retry: () => {onRetry(); list.retry();}}} columns={columns} identity="name" title={title} rowId={row => row.id} rowLabel={row => row.name}
        defs={defs} facets={async (def, others) => localFacets(held.current.items, def, others, held.current.spec)}
        searchLabel={t("manage.notifications.list.search")} emptyLabel={t("manage.notifications.list.emptySearch")} emptyInitialLabel={emptyMessage} errorLabel={errorMessage}
        actionsLabel={t("manage.notifications.list.colSend")}
    />;
}

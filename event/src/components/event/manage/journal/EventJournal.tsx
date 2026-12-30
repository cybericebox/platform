"use client";

import {downloadedToast} from "@/components/ui/feedback";
import {PageAction, PageName} from "@/components/event/manage/PageLine";
import {useCanExport, useExportGate} from "@/components/event/manage/managerContext";
import {PageMenu} from "@host/components/ui/page-menu";
import {saveCsv} from "@host/lib/csv";
import {useMemo, useState} from "react";
import type {FilterBag, FilterDef} from "@ui/table/filters";
import {IndexTable} from "@ui/table/IndexTable";
import {useIndexList, type ColumnDef} from "@ui/table/useIndexList";
import {emptyJournalFilters, getEventJournal, type JournalEntry, type JournalFilters, type JournalPage} from "@/api/manageJournal";
import {zoneLabel} from "@/components/ui/dateTimePicker";
import {useManager} from "@/components/event/manage/ManagerShell";
import {journalTime} from "@/components/event/manage/journalShared";
import {useT} from "@/i18n/useT";
import {actionLabel, changeText, groupLabel, journalChanges, JOURNAL_GROUPS, missingObject, type Labels} from "./journalModel";
import "@/components/event/manage/journal.css";

const COLUMNS = [{key: "time", width: 200}, {key: "who", width: 220}, {key: "what", width: 240}, {key: "object", width: 240}, {key: "change", width: 420}] as const;

// The dates of the filter are whole days in the viewer's zone.
function period(bag: FilterBag): {from: string; to: string} {
    const cond = bag.at;
    if (!cond) return {from: "", to: ""};
    const [first = "", second = ""] = cond.v;
    const from = cond.op === "before" ? "" : first, to = cond.op === "before" ? first : cond.op === "between" ? second : "";
    return {from: from && `${from}T00:00`, to: to && `${to}T23:59`};
}

// The log of the organizers' actions: who, when, what, from what to what, and why. `initial` is what the address of the
// page narrows it to (one object, a person, a period) until the reader asks for everything.
export function EventJournal({initial = {}}: {initial?: Partial<JournalFilters>}) {
    const t = useT()
    const {event} = useManager();
    const eventID = event.EventID;
    const [pinned, setPinned] = useState<Partial<JournalFilters>>(initial);
    const [seen, setSeen] = useState<{actors: JournalPage["Actors"]; labels: Labels}>({actors: [], labels: {}});
    const {offset} = zoneLabel();
    const canExport = useCanExport();
    const gate = useExportGate();
    const defs = useMemo<FilterDef[]>(() => [
        {key: "who", label: t("manage.eventJournal.filter.who"), type: "choice", ops: ["in"], uncounted: true, options: seen.actors.map(actor => ({value: actor.ID, label: actor.Name || actor.ID.slice(0, 8)}))},
        {key: "action", label: t("manage.eventJournal.filter.what"), type: "choice", ops: ["in"], uncounted: true, options: JOURNAL_GROUPS.map(group => ({value: group as string, label: groupLabel(group)}))},
        {key: "at", label: t("manage.eventJournal.filter.period"), type: "date"},
    ], [t, seen.actors]);
    const list = useIndexList<JournalEntry>({
        table: "event.journal", scope: `${eventID}:${JSON.stringify(pinned)}`, columns: COLUMNS, identity: "time", defs, defaultSort: {key: "time", dir: "desc"}, rowId: entry => entry.ID,
        fetch: async query => {
            const days = period(query.bag);
            const filters: JournalFilters = {...emptyJournalFilters, ...pinned, search: query.search, oldestFirst: query.sortDir === "asc",
                actorIDs: query.bag.who?.v ?? pinned.actorIDs ?? [], groups: query.bag.action?.v ?? pinned.groups ?? [],
                from: days.from || pinned.from || "", to: days.to || pinned.to || ""};
            const page = await getEventJournal(eventID, filters, query.cursor ?? null, query.pageSize);
            setSeen(current => ({actors: page.Actors.length ? page.Actors : current.actors, labels: {...current.labels, ...page.Labels}}));
            return {Items: page.Items, Total: page.Total, NextCursor: page.NextCursor};
        },
        cursor: true,
    });
    const who = (entry: JournalEntry) => entry.ActorID ? entry.ActorName || seen.labels[entry.ActorID] || entry.ActorID.slice(0, 8) : t("manage.eventJournal.platform");
    const objectName = (entry: JournalEntry) => entry.ObjectLabel || (entry.ObjectID && seen.labels[entry.ObjectID]) || missingObject(entry.ObjectType);
    const columns: ColumnDef<JournalEntry>[] = [
        {key: "time", label: t("manage.eventJournal.col.time", {offset}), sort: "time", firstDesc: true, width: 200, cell: entry => <time className="event-manage-table__nowrap" dateTime={entry.At}>{journalTime().format(new Date(entry.At))}</time>},
        {key: "who", label: t("manage.eventJournal.col.who"), width: 220, cell: who},
        {key: "what", label: t("manage.eventJournal.col.what"), width: 240, phone: "main", cell: entry => <strong className="event-journal__what">{actionLabel(entry.Action)}</strong>},
        {key: "object", label: t("manage.eventJournal.col.object"), width: 240, cell: objectName},
        {key: "change", label: t("manage.eventJournal.col.change"), width: 420, phone: "sub", cell: entry => {
            const changes = journalChanges(entry);
            if (!changes.length && !entry.Reason) return null;
            return <div className="event-journal__changecell">{changes.length > 0 && <ul className="event-journal__changes">{changes.map(item => <li key={item.key}>{changeText(item, seen.labels)}</li>)}</ul>}{entry.Reason && <p className="event-journal__reason">{t("manage.eventJournal.reason", {reason: entry.Reason})}</p>}</div>;
        }},
    ];
    async function exportRows() {
        const rows = await list.allRows();
        saveCsv([[t("manage.eventJournal.col.time", {offset}), t("manage.eventJournal.col.who"), t("manage.eventJournal.col.what"), t("manage.eventJournal.col.object"), t("manage.eventJournal.col.change")],
            ...rows.map(entry => [journalTime().format(new Date(entry.At)), who(entry), actionLabel(entry.Action), objectName(entry),
                [...journalChanges(entry).map(item => changeText(item, seen.labels)), entry.Reason ? t("manage.eventJournal.reason", {reason: entry.Reason}) : ""].filter(Boolean).join("; ")])], "journal.csv");
        downloadedToast(t);
    }
    const narrowed = Object.values(pinned).some(value => Array.isArray(value) ? value.length : !!value);

    return <div className="event-manage-settings event-journal ib-index event-table-bleed">
        <PageName>{t("manage.eventJournal.title")}</PageName>
        {canExport && <PageAction><PageMenu onExport={async () => {await gate(exportRows)();}} disabled={!list.total} items={[]} /></PageAction>}
        {narrowed && <p className="event-journal__pinned" role="status">{t("manage.eventJournal.pinned")}<button className="ib-btn ib-btn--ghost ib-btn--sm" type="button" onClick={() => setPinned({})}>{t("manage.eventJournal.showAll")}</button></p>}
        <IndexTable<JournalEntry> bare list={list} columns={columns} identity="time" title={t("manage.eventJournal.title")} rowId={entry => entry.ID} rowLabel={entry => actionLabel(entry.Action)} defs={defs}
            searchLabel={t("manage.eventJournal.search")} emptyLabel={t("manage.eventJournal.emptyFiltered")} emptyInitialLabel={t("manage.eventJournal.empty")} errorLabel={t("manage.eventJournal.loadFailed")} actionsLabel={t("manage.staff.col.actions")} />
    </div>;
}

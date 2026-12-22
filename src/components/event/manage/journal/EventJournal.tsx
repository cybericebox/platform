"use client";

import {useMemo, useState} from "react";
import {useInfiniteQuery} from "@tanstack/react-query";
import {emptyJournalFilters, getEventJournal, type JournalEntry, type JournalFilters} from "@/api/manageJournal";
import {EventButton} from "@/components/ui/EventButton";
import {EventSelect} from "@/components/ui/EventSelect";
import {zoneLabel} from "@/components/ui/dateTimePicker";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageTable} from "@/components/event/manage/ManageTable";
import {journalTime, PeriodFilters} from "@/components/event/manage/journalShared";
import {t} from "@/i18n/t";
import {actionLabel, changeText, groupLabel, journalChanges, JOURNAL_GROUPS, objectLabel} from "./journalModel";
import "@/components/event/manage/journal.css";

const all = "all";

// The log of the organizers' actions: who, when, what, from what to what, and why. One component for the whole page and
// for a slice of it (a person or a team): `fixed` pins the object, the filter bar then shows only the open filters.
export function EventJournal({fixed = {}, bar = true, initial = {}}: {fixed?: Partial<Pick<JournalFilters, "objectType" | "objectID" | "actorID" | "group">>; bar?: boolean; initial?: Partial<JournalFilters>}) {
    const {event} = useManager();
    const eventID = event.EventID;
    const [chosen, setChosen] = useState<JournalFilters>(() => ({...emptyJournalFilters, ...initial}));
    const filters = useMemo<JournalFilters>(() => ({...chosen, ...Object.fromEntries(Object.entries(fixed).filter(([, value]) => value))}), [chosen, fixed]);
    const query = useInfiniteQuery({
        queryKey: ["event-journal", eventID, filters],
        queryFn: ({pageParam}) => getEventJournal(eventID, filters, pageParam),
        initialPageParam: null as string | null,
        getNextPageParam: last => last.NextCursor,
        refetchOnWindowFocus: false,
    });
    const items = useMemo(() => query.data?.pages.flatMap(page => page.Items) ?? [], [query.data]);
    // The people who acted, as far as the log has been read: the filter lists them by name.
    const [seen, setSeen] = useState<Map<string, string>>(new Map());
    const people = useMemo(() => {
        const next = new Map(seen);
        for (const entry of items) if (entry.ActorID) next.set(entry.ActorID, entry.ActorName || entry.ActorID.slice(0, 8));
        return next;
    }, [items, seen]);
    const {offset} = zoneLabel();
    const filtered = !!(chosen.actorID || chosen.group || chosen.objectType || chosen.objectID || chosen.from || chosen.to);
    const state = query.isPending ? "loading" : query.isError && !query.data ? "error" : items.length === 0 ? "empty" : "ready";
    const change = (patch: Partial<JournalFilters>) => {
        setSeen(people);
        setChosen(current => ({...current, ...patch}));
    };
    const who = (entry: JournalEntry) => entry.ActorID ? entry.ActorName || entry.ActorID.slice(0, 8) : t("manage.eventJournal.platform");

    const toolbar = bar ? <>
        <EventSelect ariaLabel={t("manage.eventJournal.who")} value={chosen.actorID ?? all} options={[{value: all, label: t("manage.eventJournal.allPeople")}, ...[...people].map(([value, label]) => ({value, label}))]} onValueChange={value => change({actorID: value === all ? null : value})} />
        <EventSelect ariaLabel={t("manage.eventJournal.what")} value={chosen.group ?? all} options={[{value: all, label: t("manage.eventJournal.allActions")}, ...JOURNAL_GROUPS.map(group => ({value: group, label: groupLabel(group)}))]} onValueChange={value => change({group: value === all ? null : value})} />
        <PeriodFilters from={chosen.from} to={chosen.to} onChange={change} />
        {filtered && <button className="ib-btn ib-btn--sm" type="button" onClick={() => change(emptyJournalFilters)}>{t("manage.attempts.filter.reset")}</button>}
    </> : undefined;

    return <ManageTable event={event} state={state} busy={query.isFetching && !query.isFetchingNextPage && !!query.data} cards label={t("manage.eventJournal.title")}
        loadingLabel={t("manage.eventJournal.loading")} emptyMessage={filtered ? t("manage.eventJournal.emptyFiltered") : t("manage.eventJournal.empty")} errorMessage={t("manage.eventJournal.loadFailed")} onRetry={() => void query.refetch()} error={query.error}
        toolbar={toolbar}
        head={<tr>
            <th scope="col">{t("manage.eventJournal.col.time", {offset})}</th>
            <th scope="col">{t("manage.eventJournal.col.who")}</th>
            <th scope="col">{t("manage.eventJournal.col.what")}</th>
            <th scope="col">{t("manage.eventJournal.col.change")}</th>
        </tr>}
        footer={query.hasNextPage ? <div className="event-journal__more"><EventButton className="ib-btn ib-btn--sm" type="button" busy={query.isFetchingNextPage} busyLabel={t("common.busy.loadingMore")} onClick={() => void query.fetchNextPage()}>{t("manage.eventJournal.more")}</EventButton></div> : undefined}>
        <tbody>{items.map(entry => {
            const changes = journalChanges(entry);
            return <tr key={entry.ID}>
                <td className="event-manage-table__nowrap"><time dateTime={entry.At}>{journalTime.format(new Date(entry.At))}</time></td>
                <td>{who(entry)}</td>
                <td><span className="event-manage-table__person"><strong>{actionLabel(entry.Action)}</strong>{(entry.ObjectLabel || entry.ObjectType) && <small>{entry.ObjectLabel || objectLabel(entry.ObjectType)}</small>}</span></td>
                <td>{changes.length > 0 && <ul className="event-journal__changes">{changes.map(item => <li key={item.key}>{changeText(item)}</li>)}</ul>}{entry.Reason && <p className="event-journal__reason">{t("manage.eventJournal.reason", {reason: entry.Reason})}</p>}</td>
            </tr>;
        })}</tbody>
    </ManageTable>;
}

"use client";

import { useT } from "@/i18n/useT"
import {useRememberedState} from "@/utils/rememberedState";
import {useMemo, useState} from "react";
import {useInfiniteQuery} from "@tanstack/react-query";
import {emptyJournalFilters, getEventJournal, type JournalEntry, type JournalFilters} from "@/api/manageJournal";
import {EventButton} from "@/components/ui/EventButton";
import {EventSelect} from "@/components/ui/EventSelect";
import {localFromISO, zoneLabel} from "@/components/ui/dateTimePicker";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageTable} from "@/components/event/manage/ManageTable";
import {journalTime, PeriodFilters} from "@/components/event/manage/journalShared";
import {actionLabel, changeText, groupLabel, journalChanges, JOURNAL_GROUPS, missingObject, type Labels} from "./journalModel";
import "@/components/event/manage/journal.css";

const all = "all";
type Period = "all" | "today" | "day" | "custom";

// The period as one choice; «свій» opens the two pickers.
function periodBounds(period: Exclude<Period, "custom">): {from: string; to: string} {
    const now = new Date();
    if (period === "today") return {from: localFromISO(new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()), to: ""};
    if (period === "day") return {from: localFromISO(new Date(now.getTime() - 24 * 3600_000).toISOString()), to: ""};
    return {from: "", to: ""};
}

// The log of the organizers' actions: who, when, what, from what to what, and why. One component for the whole page and
// for a slice of it (a person or a team): `fixed` pins the object, the filter bar then shows only the open filters.
export function EventJournal({fixed = {}, bar = true, initial = {}}: {fixed?: Partial<Pick<JournalFilters, "objectType" | "objectID" | "actorID" | "group">>; bar?: boolean; initial?: Partial<JournalFilters>}) {
    const t = useT()
    const {event} = useManager();
    const eventID = event.EventID;
    const [chosen, setChosen] = useRememberedState<JournalFilters>(`journal ${JSON.stringify([fixed, initial])}`, () => ({...emptyJournalFilters, ...initial}));
    const [period, setPeriod] = useState<Period>(initial.from || initial.to ? "custom" : "all");
    const filters = useMemo<JournalFilters>(() => ({...chosen, ...Object.fromEntries(Object.entries(fixed).filter(([, value]) => value))}), [chosen, fixed]);
    const query = useInfiniteQuery({
        queryKey: ["event-journal", eventID, filters],
        queryFn: ({pageParam}) => getEventJournal(eventID, filters, pageParam),
        initialPageParam: null as string | null,
        getNextPageParam: last => last.NextCursor,
        refetchOnWindowFocus: false,
    });
    const items = useMemo(() => query.data?.pages.flatMap(page => page.Items) ?? [], [query.data]);
    const labels = useMemo<Labels>(() => Object.assign({}, ...(query.data?.pages.map(page => page.Labels) ?? [])), [query.data]);
    // The people who acted, as far as the log has been read: the filter lists them by name.
    const [seen, setSeen] = useState<Map<string, string>>(new Map());
    const people = useMemo(() => {
        const next = new Map(seen);
        for (const entry of items) if (entry.ActorID) next.set(entry.ActorID, entry.ActorName || labels[entry.ActorID] || entry.ActorID.slice(0, 8));
        return next;
    }, [items, labels, seen]);
    const {offset} = zoneLabel();
    const filtered = !!(chosen.actorID || chosen.group || chosen.objectType || chosen.objectID || chosen.from || chosen.to);
    const state = query.isPending ? "loading" : query.isError && !query.data ? "error" : items.length === 0 ? "empty" : "ready";
    const change = (patch: Partial<JournalFilters>) => {
        setSeen(people);
        setChosen(current => ({...current, ...patch}));
    };
    const choosePeriod = (value: string) => {
        const next = value as Period;
        setPeriod(next);
        if (next !== "custom") change(periodBounds(next));
    };
    const who = (entry: JournalEntry) => entry.ActorID ? entry.ActorName || labels[entry.ActorID] || entry.ActorID.slice(0, 8) : t("manage.eventJournal.platform");
    const objectName = (entry: JournalEntry) => entry.ObjectLabel || (entry.ObjectID && labels[entry.ObjectID]) || missingObject(entry.ObjectType);

    const toolbar = bar ? <>
        <div className="event-journal__filters">
            <EventSelect prefix={t("manage.eventJournal.filter.who")} ariaLabel={t("manage.eventJournal.who")} value={chosen.actorID ?? all} options={[{value: all, label: t("manage.eventJournal.allPeople")}, ...[...people].map(([value, label]) => ({value, label}))]} onValueChange={value => change({actorID: value === all ? null : value})} />
            <EventSelect prefix={t("manage.eventJournal.filter.what")} ariaLabel={t("manage.eventJournal.what")} value={chosen.group ?? all} options={[{value: all, label: t("manage.eventJournal.allActions")}, ...JOURNAL_GROUPS.map(group => ({value: group, label: groupLabel(group)}))]} onValueChange={value => change({group: value === all ? null : value})} />
            <EventSelect prefix={t("manage.eventJournal.filter.period")} ariaLabel={t("manage.eventJournal.filter.period")} value={period} options={(["all", "today", "day", "custom"] as const).map(value => ({value, label: t(`manage.eventJournal.period.${value}`)}))} onValueChange={choosePeriod} />
            {filtered && <button className="ib-btn ib-btn--sm" type="button" onClick={() => {setPeriod("all"); change(emptyJournalFilters);}}>{t("manage.attempts.filter.reset")}</button>}
        </div>
        {period === "custom" && <div className="event-journal__custom"><PeriodFilters from={chosen.from} to={chosen.to} onChange={change} /></div>}
    </> : undefined;

    return <ManageTable event={event} state={state} fit busy={query.isFetching && !query.isFetchingNextPage && !!query.data} cards label={t("manage.eventJournal.title")}
        loadingLabel={t("manage.eventJournal.loading")} emptyMessage={filtered ? t("manage.eventJournal.emptyFiltered") : t("manage.eventJournal.empty")} emptyPicture={filtered ? "search" : "table"} onReset={filtered ? () => {setPeriod("all"); change(emptyJournalFilters);} : undefined} errorMessage={t("manage.eventJournal.loadFailed")} onRetry={() => void query.refetch()} error={query.error}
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
                <td className="event-manage-table__nowrap"><time dateTime={entry.At}>{journalTime().format(new Date(entry.At))}</time></td>
                <td>{who(entry)}</td>
                <td><span className="event-manage-table__person"><strong>{actionLabel(entry.Action)}</strong><small>{objectName(entry)}</small></span></td>
                <td className="event-journal__changecell">{changes.length > 0 && <ul className="event-journal__changes">{changes.map(item => <li key={item.key}>{changeText(item, labels)}</li>)}</ul>}{entry.Reason && <p className="event-journal__reason">{t("manage.eventJournal.reason", {reason: entry.Reason})}</p>}</td>
            </tr>;
        })}</tbody>
    </ManageTable>;
}

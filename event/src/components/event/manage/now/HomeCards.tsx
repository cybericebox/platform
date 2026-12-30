"use client";

import {useT} from "@/i18n/useT";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventLoading} from "@/components/event/EventLoading";
import {EmptyState} from "@/components/ui/EmptyState";
import {tPlural} from "@/i18n/t";
import {useQuery} from "@tanstack/react-query";
import Link from "next/link";
import {ChevronRight} from "lucide-react";
import {getEventExerciseAttachments} from "@/api/manageChallenges";
import type {ManageOverview} from "@/api/manageOverview";
import {showingOf, showingText, SHOWING} from "@/components/event/manage/exercises/showingModel";
import {actionLabel} from "@/components/event/manage/journal/journalModel";
import {figure, timeLabel} from "./nowModel";

// The overview's lower cards. A read the viewer has no right to (null) leaves its card out; one still on its way
// (undefined) holds the card with the loader, so nothing jumps.
export function Card({title, href, more, children}: {title: string; href?: string; more?: string; children: React.ReactNode}) {
    return <section className="event-now__card" aria-label={title}>
        <header><h2>{title}</h2>{href && <Link className="event-now__all" href={href}>{more}<ChevronRight size={16} aria-hidden="true" /></Link>}</header>
        {children}
    </section>;
}

function Waiting({title, items, empty}: {title: string; items: unknown; empty: string}) {
    const {event} = useManager();
    return <Card title={title}>{items === undefined ? <EventLoading event={event} /> : <EmptyState picture="table" message={empty} />}</Card>;
}

// A short table of a card: no search, no sorting, no row actions.
// `named`: the first column is a name that may wrap; otherwise it is a short number or time.
const Table = ({label, heads, rows, named}: {label: string; heads: string[]; rows: {key: string; cells: React.ReactNode[]}[]; named?: boolean}) =>
    <div className="ib-table-wrap"><table className={named ? "ib-table event-now__table event-now__table--named" : "ib-table event-now__table"} aria-label={label}>
        <thead><tr>{heads.map(head => <th key={head} scope="col">{head}</th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.key}>{row.cells.map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody>
    </table></div>;

export function TopPlaces({items, title}: {items: ManageOverview["Top"] | undefined; title: string}) {
    const t = useT()
    if (items === null) return null;
    if (!items?.length) return <Waiting title={title} items={items} empty={t("manage.now.empty.top")} />;
    return <Card title={title} href="/manage/results/table" more={t("manage.now.allResults")}>
        <Table label={title} heads={[t("manage.now.column.place"), t("manage.now.column.team"), t("manage.now.column.points")]}
            rows={items.map(team => ({key: team.TeamID, cells: [<span className="ib-num" key="place">{team.Rank}</span>, team.Name, <span className="ib-num" key="points">{figure(team.Points)}</span>]}))} />
    </Card>;
}

// What happened lately: the actions of the staff and of the teams.
export function RecentActions({items, now}: {items: ManageOverview["Recent"] | undefined; now: number}) {
    const t = useT()
    if (items === null) return null;
    if (!items?.length) return <Waiting title={t("manage.now.recent")} items={items} empty={t("manage.now.empty.recent")} />;
    const line = (entry: NonNullable<ManageOverview["Recent"]>[number]) => {
        const times = entry.Count > 1 ? ` · ${tPlural("manage.now.times", entry.Count)}` : "";
        if (entry.Kind === "solve") return t("manage.now.recent.solve", {team: entry.TeamName, task: entry.ObjectName}) + times;
        if (entry.Kind === "wrong_answer") return t("manage.now.recent.wrong", {team: entry.TeamName}) + times;
        const name = entry.ObjectName || entry.TeamName;
        return (name ? `${actionLabel(entry.Kind)} · ${name}` : actionLabel(entry.Kind)) + times;
    };
    // The same action one after another is one line, at the time of the latest, with how many times.
    const rows: {entry: NonNullable<ManageOverview["Recent"]>[number]; count: number}[] = [];
    for (const entry of items) {
        const last = rows[rows.length - 1];
        if (last && last.entry.Kind === entry.Kind && last.entry.TeamName === entry.TeamName && last.entry.ObjectName === entry.ObjectName) last.count += entry.Count || 1;
        else rows.push({entry, count: entry.Count || 1});
    }
    return <Card title={t("manage.now.recent")} href="/manage/journal" more={t("manage.now.journal")}>
        <Table label={t("manage.now.recent")} heads={[t("manage.now.column.time"), t("manage.now.column.event")]}
            rows={rows.map(({entry, count}, index) => ({key: `${entry.At}-${index}`, cells: [<time className="ib-num" dateTime={entry.At} key="at">{timeLabel(entry.At, now)}</time>, line({...entry, Count: count})]}))} />
    </Card>;
}

// Before the start: who has joined lately.
export function NewPeople({items, now}: {items: ManageOverview["NewPeople"] | undefined; now: number}) {
    const t = useT()
    if (items === null) return null;
    if (!items?.length) return <Waiting title={t("manage.now.people.title")} items={items} empty={t("manage.now.empty.people")} />;
    const line = (entry: NonNullable<ManageOverview["NewPeople"]>[number]) => entry.Kind === "participants" ? tPlural("manage.now.people.joined", entry.Count)
        : t(`manage.now.people.${entry.Kind}`, {team: entry.TeamName});
    return <Card title={t("manage.now.people.title")}>
        <Table label={t("manage.now.people.title")} heads={[t("manage.now.column.when"), t("manage.now.column.what")]}
            rows={items.map((entry, index) => ({key: `${entry.At}-${index}`, cells: [<time className="ib-num" dateTime={entry.At} key="at">{timeLabel(entry.At, now)}</time>, line(entry)]}))} />
    </Card>;
}

// Before the start: what is in the event and when each module shows.
export function ModuleCards({eventID}: {eventID: string}) {
    const t = useT()
    const {data: attachments, isError} = useQuery({queryKey: ["event-exercise-attachments", eventID], queryFn: () => getEventExerciseAttachments(eventID), retry: false});
    const active = (attachments ?? []).filter(item => item.Status === 0 && !item.SupersededAt && !item.DetachedAt);
    if (isError && !attachments) return null;
    if (!active.length) return <Waiting title={t("manage.nav.modules")} items={attachments} empty={t("manage.now.empty.modules")} />;
    return <Card title={t("manage.nav.modules")} href="/manage/modules" more={t("manage.now.all")}>
        <Table named label={t("manage.nav.modules")} heads={[t("manage.now.column.module"), t("manage.now.column.tasks"), t("manage.now.column.opens")]}
            rows={active.map(item => ({key: item.ID, cells: [<Link key="name" href={`/manage/modules?select=${item.ID}`}>{item.ExerciseName}</Link>, <span className="ib-num" key="tasks">{item.TaskCount ?? ""}</span>,
                item.OpenMode === SHOWING.notChosen ? <span key="showing" className="ib-tag ib-tag--warn">{t("manage.showing.notChosen")}</span> : showingText(showingOf(item), item.StageID !== null)]}))} />
    </Card>;
}

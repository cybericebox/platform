"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {getManageStages} from "@/api/manageStages";
import {useManager} from "@/components/event/manage/ManagerShell";
import {localFromISO} from "@/components/ui/dateTimePicker";
import {EventDateTimePicker} from "@/components/ui/EventDateTimePicker";
import {EventSelect} from "@/components/ui/EventSelect";
import {useJournalOptions} from "../journalShared";
import type {AnalyticsFilters} from "./useAnalyticsFilters";
import "./analytics.css";

const custom = "custom";
const minute = (iso: string | null) => iso ? Math.floor(Date.parse(iso) / 60_000) : null;

// Period (the whole event, one of its stages or a range of one's own), then team or participant, then task.
export function AnalyticsFilterRow({filters, team = false, task = false}: {filters: AnalyticsFilters; team?: boolean; task?: boolean}) {
    const t = useT()
    const {event} = useManager();
    const teamMode = event.Participation === 1;
    const options = useJournalOptions();
    // A viewer without the right to read the stages still has the whole event and the range.
    const stages = useQuery({queryKey: ["event-management-stages", event.EventID], queryFn: () => getManageStages(event.EventID), retry: false, refetchOnWindowFocus: false}).data ?? [];
    const [ranged, setRanged] = useState(false);
    const stage = stages.find(item => minute(item.OpensAt) === minute(filters.period.from) && minute(item.ClosesAt) === minute(filters.period.to));
    const bounded = !!filters.from || !!filters.to;
    const part = stage ? stage.ID : bounded || ranged ? custom : "";

    function choosePart(value: string) {
        const next = stages.find(item => item.ID === value);
        setRanged(value === custom);
        if (next) filters.setPeriod({from: localFromISO(next.OpensAt, true), to: localFromISO(next.ClosesAt, true)});
        else if (value === "") filters.setPeriod({});
    }

    const withAll = (list: {value: string; label: string}[]) => list.map((item, index) => index === 0 ? {...item, value: ""} : item);
    return <div className="event-analytics-filters" role="group" aria-label={t("manage.analytics.filters.label")}>
        <EventSelect ariaLabel={t("manage.analytics.filters.period")} value={part} onValueChange={choosePart}
            options={[{value: "", label: t("manage.analytics.filters.whole")}, ...stages.map(item => ({value: item.ID, label: item.Name})), {value: custom, label: t("manage.analytics.filters.custom")}]} />
        {part === custom && <>
            <EventDateTimePicker ariaLabel={t("manage.analytics.period.from")} placeholder={t("manage.analytics.period.from")} allowClear value={filters.from} onChange={from => filters.setPeriod({from, to: filters.to})} />
            <EventDateTimePicker ariaLabel={t("manage.analytics.period.to")} placeholder={t("manage.analytics.period.to")} allowClear value={filters.to} onChange={to => filters.setPeriod({from: filters.from, to})} />
        </>}
        {team && <EventSelect ariaLabel={teamMode ? t("manage.attempts.team") : t("manage.attempts.participant")} value={filters.team ?? ""} options={withAll(options.teams)} onValueChange={filters.setTeam} />}
        {task && <EventSelect ariaLabel={t("manage.attempts.challenge")} value={filters.task ?? ""} options={withAll(options.challenges)} onValueChange={filters.setTask} />}
    </div>;
}

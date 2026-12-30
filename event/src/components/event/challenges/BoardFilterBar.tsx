"use client";

import { useT } from "@/i18n/useT"
import type {BoardStage} from "@/api/participantChallenges";
import {EventSelect} from "@/components/ui/EventSelect";
import {UNSTAGED, type BoardFilters, type BoardStatus} from "./challengeBoardModel";
import {partOptions} from "@/utils/partLabel";

// The board filters that belong to the page: the status (not over the list of modules) and the part, when the event has
// more than one.
export function BoardFilterBar({status: byStatus = true, filters, stages, hasClosed, hasUnstaged, onChange}: {status?: boolean; filters: BoardFilters; stages: BoardStage[]; hasClosed: boolean; hasUnstaged: boolean; onChange: (filters: BoardFilters) => void}) {
    const t = useT()
    const stageOptions = [
        {value: "", label: t("challenges.filter.stage.all")},
        ...(hasUnstaged ? [{value: UNSTAGED, label: t("challenges.filter.stage.none")}] : []),
        ...partOptions(stages),
    ];
    const statusOptions: {value: BoardStatus; label: string}[] = [
        {value: "", label: t("challenges.filter.status.all")},
        {value: "open", label: t("challenges.filter.status.open")},
        {value: "solved", label: t("challenges.filter.status.solved")},
        ...(hasClosed ? [{value: "closed" as const, label: t("challenges.filter.status.closed")}] : []),
    ];
    return <div className="event-board-filters" role="group" aria-label={t("challenges.filter.aria")}>
        {byStatus && <EventSelect className="event-board-filters__select" ariaLabel={t("challenges.filter.status")} value={filters.status} options={statusOptions} onValueChange={status => onChange({...filters, status: status as BoardStatus})} />}
        {stages.length > 1 && <EventSelect className="event-board-filters__select" ariaLabel={t("challenges.filter.stage")} value={filters.stage} options={stageOptions} onValueChange={stage => onChange({...filters, stage})} />}
    </div>;
}

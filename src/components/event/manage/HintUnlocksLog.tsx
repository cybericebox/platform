"use client";

import { useT } from "@/i18n/useT"
import {useEffect} from "react";
import {useQuery} from "@tanstack/react-query";
import type {JournalLive} from "./AttemptsManager";
import {getHintUnlocks, type HintUnlock} from "@/api/manageChallenges";
import {hintCostLabel} from "@/components/event/challenges/hintModel";
import {parseLocal, zoneLabel} from "@/components/ui/dateTimePicker";
import {useManager} from "./ManagerShell";
import {journalID, journalTime, useJournalFilterSpecs} from "./journalShared";
import {SortHeader, TableToolbar} from "./TableFilters";
import {sortRows} from "./tableFilterModel";
import {useTableState} from "./useTableState";
import {ManageTable, ManageTablePagination} from "./ManageTable";
import type {DataFreshness} from "./LiveStatus";

export type HintFilters = {teamID: string | null; participantID: string | null; challengeID: string | null; from: string; to: string};
export const emptyHintFilters: HintFilters = {teamID: null, participantID: null, challengeID: null, from: "", to: ""};

// The API returns the whole log (newest first); filters apply here. Period
// bounds are the picker's local values: from inclusive, to exclusive.
export function filterHintUnlocks(items: HintUnlock[], filters: HintFilters): HintUnlock[] {
    const from = parseLocal(filters.from)?.getTime() ?? null;
    const to = parseLocal(filters.to)?.getTime() ?? null;
    return items.filter(item => {
        const at = Date.parse(item.UnlockedAt);
        return (!filters.teamID || item.TeamID === filters.teamID)
            && (!filters.participantID || item.UnlockedBy === filters.participantID)
            && (!filters.challengeID || item.EventChallengeID === filters.challengeID)
            && (from === null || at >= from) && (to === null || at < to);
    });
}

// “Hints” view of “Attempts log”: who opened which hint, when and for how much.
// Silent fallback while the journal stream reconnects.
const HINTS_POLL_SECONDS = 30;

export function HintUnlocksLog({live: {stream, aliveAt}, onStatus}: {live: JournalLive; onStatus?: (status: {freshness: DataFreshness; updatedAt: number}) => void}) {
    const t = useT()
    const {event} = useManager();
    const teamMode = event.Participation === 1;
    const specs = useJournalFilterSpecs();
    const table = useTableState(specs, {key: "time", desc: true});
    const filters: HintFilters = {teamID: journalID(table.drafts, "teamId"), participantID: journalID(table.drafts, "participantId"), challengeID: journalID(table.drafts, "challengeId"), from: table.drafts.at?.from ?? "", to: table.drafts.at?.to ?? ""};
    const unlocks = useQuery({queryKey: ["event-hint-unlocks", event.EventID], queryFn: () => getHintUnlocks(event.EventID), refetchInterval: stream === "fallback" ? HINTS_POLL_SECONDS * 1000 : false, refetchOnWindowFocus: false});
    const updatedAt = Math.max(unlocks.dataUpdatedAt, aliveAt);
    const failing = unlocks.isError;
    useEffect(() => {onStatus?.({freshness: {kind: "stream", mode: stream, pollSeconds: HINTS_POLL_SECONDS, failing}, updatedAt});}, [onStatus, stream, failing, updatedAt]);
    const matching = sortRows(filterHintUnlocks(unlocks.data ?? [], filters), table.sort, (item, key) => key === "time" ? Date.parse(item.UnlockedAt)
        : key === "team" ? item.TeamName : key === "task" ? item.ChallengeName : key === "hint" ? item.HintIndex : key === "openedBy" ? item.UnlockedByName : key === "cost" ? item.Cost : null);
    const pages = Math.max(1, Math.ceil(matching.length / table.pageSize));
    const current = Math.min(table.page, pages);
    const rows = matching.slice((current - 1) * table.pageSize, current * table.pageSize);
    const filtered = filters.teamID !== null || filters.participantID !== null || filters.challengeID !== null || !!filters.from || !!filters.to;
    const busy = unlocks.isFetching && !!unlocks.data;
    const state = unlocks.isPending ? "loading" : unlocks.isError && !unlocks.data ? "error" : rows.length === 0 ? "empty" : "ready";
    const {offset} = zoneLabel();

    const head = (key: string, label: string, numeric = false) => <SortHeader columnKey={key} label={label} numeric={numeric} sort={table.sort} onSort={table.setSort} />;

    return <ManageTable cards event={event} state={state} busy={busy} loadingLabel={t("manage.hints.loading")} emptyMessage={filtered ? t("manage.hints.emptyFiltered") : t("manage.hints.empty")} emptyPicture={filtered ? "search" : "table"} onReset={filtered ? table.reset : undefined} errorMessage={t("manage.hints.loadFailed")} onRetry={() => void unlocks.refetch()} error={unlocks.error}
        toolbar={<TableToolbar table={table} specs={specs} />}
        head={<tr>
            {head("time", t("manage.attempts.col.time", {offset}))}
            {head("team", teamMode ? t("manage.hints.col.team") : t("manage.hints.col.participant"))}
            {head("task", t("manage.hints.col.challenge"))}
            {head("hint", t("manage.hints.col.hint"))}
            {teamMode && head("openedBy", t("manage.hints.col.openedBy"))}
            {head("cost", t("manage.hints.col.cost"), true)}
        </tr>}
        footer={<ManageTablePagination event={event} page={current} pageSize={table.pageSize} total={matching.length} hasNext={current < pages} busy={busy} onPrevious={() => table.setPage(current - 1)} onNext={() => table.setPage(current + 1)} onPageSize={table.setPageSize} />}>
        <tbody>{rows.map(item => <tr key={`${item.TeamID}-${item.HintID}`}>
            <td className="event-manage-table__nowrap"><time dateTime={item.UnlockedAt}>{journalTime().format(new Date(item.UnlockedAt))}</time></td>
            <td>{item.TeamName}</td>
            <td>{item.ChallengeName || t("manage.hints.col.challenge")}</td>
            <td>{t("manage.hints.hintNumber", {number: item.HintIndex + 1})}</td>
            {teamMode && <td>{item.UnlockedByName || <span className="event-manage-table__dim">{t("manage.journal.none")}</span>}</td>}
            <td className="ib-num">{hintCostLabel(item.Cost)}</td>
        </tr>)}</tbody>
    </ManageTable>;
}

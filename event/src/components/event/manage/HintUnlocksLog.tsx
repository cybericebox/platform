"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import {IndexTable} from "@ui/table/IndexTable";
import type {ColumnDef, ListQuery} from "@ui/table/useIndexList";
import {journalQuery, useJournalDefs, useLinkedFilters} from "./journalTable";
import {useServedList} from "./useServedList";
import type {JournalLive} from "./AttemptsManager";
import {getHintUnlocksPage, type HintUnlock} from "@/api/manageChallenges";
import {hintCostLabel} from "@/components/event/challenges/hintModel";
import {parseLocal, zoneLabel} from "@/components/ui/dateTimePicker";
import {useManager} from "./ManagerShell";
import {journalTime} from "./journalShared";
import {PageAction} from "./PageLine";
import {LiveStatus} from "./LiveStatus";
import {ExportMenu, saveList} from "./ExportMenu";

// A picked wall-clock bound as the moment the server compares with.
const moment = (value: string) => parseLocal(value)?.toISOString();

// “Hints” view of “Attempts log”: who opened which hint, when and for how much.
// Silent fallback while the journal stream reconnects.
const HINTS_POLL_SECONDS = 30;

export function HintUnlocksLog({live: {stream, aliveAt, finished}}: {live: JournalLive}) {
    const t = useT()
    const {event} = useManager();
    const teamMode = event.Participation === 1;
    const defs = useJournalDefs();
    const {offset} = zoneLabel();
    const hint = (item: HintUnlock) => t("manage.hints.hintNumber", {number: item.HintIndex + 1});
    const columns: ColumnDef<HintUnlock>[] = [
        {key: "team", sort: "team", label: teamMode ? t("manage.hints.col.team") : t("manage.hints.col.participant"), width: 220, text: item => item.TeamName, cell: item => <strong>{item.TeamName}</strong>},
        {key: "time", sort: "time", firstDesc: true, label: t("manage.attempts.col.time", {offset}), width: 190, text: item => journalTime().format(new Date(item.UnlockedAt)), cell: item => <time dateTime={item.UnlockedAt}>{journalTime().format(new Date(item.UnlockedAt))}</time>},
        {key: "task", sort: "task", label: t("manage.hints.col.challenge"), width: 240, text: item => item.ChallengeName, cell: item => item.ChallengeName || t("manage.hints.col.challenge")},
        {key: "hint", sort: "hint", label: t("manage.hints.col.hint"), width: 160, text: hint, cell: hint},
        ...(teamMode ? [{key: "openedBy", sort: "openedBy", label: t("manage.hints.col.openedBy"), width: 200, text: (item: HintUnlock) => item.UnlockedByName ?? "", cell: (item: HintUnlock) => item.UnlockedByName || t("manage.journal.none")}] : []),
        {key: "cost", sort: "cost", firstDesc: true, label: t("manage.hints.col.cost"), width: 120, phone: "end", text: item => hintCostLabel(item.Cost), cell: item => <span className="ib-num">{hintCostLabel(item.Cost)}</span>},
    ];
    // When the rows were last read and whether that read failed, for the line of the live status.
    const [read, setRead] = useState({at: 0, failed: false});
    async function fetchPage(query: ListQuery) {
        const {from, to, ...ids} = journalQuery(query.bag);
        try {
            const page = await getHintUnlocksPage(event.EventID, {pageSize: query.pageSize, cursor: query.cursor, sortBy: query.sortBy, sortDir: query.sortDir, search: query.search, ...ids, from: moment(from), to: moment(to)});
            setRead({at: Date.now(), failed: false});
            return {Items: page.Items, Total: page.Total, NextCursor: page.NextCursor};
        } catch (error) {
            setRead(current => ({...current, failed: true}));
            throw error;
        }
    }
    const list = useServedList<HintUnlock>({queryKey: ["event-hint-unlocks", event.EventID], fetch: fetchPage, cursor: true, refetchInterval: stream === "fallback" ? HINTS_POLL_SECONDS * 1000 : undefined,
        table: "event.journal.hints", scope: event.EventID, columns, identity: "team", defs, rowId: item => `${item.TeamID}-${item.HintID}`, defaultSort: {key: "time", dir: "desc"}});
    useLinkedFilters(list.bag, list.setBag);

    return <div className="journal-list event-table-bleed ib-index">
        <PageAction>
            {!finished && <LiveStatus freshness={{kind: "stream", mode: stream, pollSeconds: HINTS_POLL_SECONDS, failing: read.failed}} updatedAt={Math.max(read.at, aliveAt)} />}
            <ExportMenu disabled={list.total === 0} run={() => saveList(list, columns, "hints")} />
        </PageAction>
        <IndexTable<HintUnlock> bare list={list} columns={columns} identity="team" title={t("manage.journal.view.hints")} rowId={item => `${item.TeamID}-${item.HintID}`} rowLabel={item => `${item.TeamName}, ${hint(item)}`} defs={defs}
            searchLabel={t("manage.hints.search")} emptyLabel={t("manage.hints.emptyFiltered")} emptyInitialLabel={t("manage.hints.empty")} errorLabel={t("manage.hints.loadFailed")} actionsLabel={t("manage.hints.col.hint")} />
    </div>;
}

"use client";

import {useEffect, useRef, type ReactNode} from "react";
import {IndexTable} from "@ui/table/IndexTable";
import {useIndexList, type ColumnDef} from "@ui/table/useIndexList";
import {localPage, type LocalSpec} from "@ui/table/localList";
import {useT} from "@/i18n/useT";
import type {BoardSet} from "./challengeOrder";

export type ModuleRow = BoardSet & {id: string; name: string; detached: boolean; place: number};

export type ModuleSort = Record<string, (row: ModuleRow) => string | number>;

// The modules of the event as the shared table of the panel. The rows come whole from the caller, so the table reads
// them again whenever they change.
export function ModuleTable({eventID, hidden, rows, columns, sort, details, current, onRowClick, rowActions, bulk, pick, emptyMessage}: {
    eventID: string;
    /** Columns off until the person switches them on: what would say the same in every row. */
    hidden: readonly string[]; rows: ModuleRow[]; columns: ColumnDef<ModuleRow>[]; sort: ModuleSort; details: ReactNode; current: string | null;
    onRowClick: (row: ModuleRow) => void; rowActions?: (row: ModuleRow) => ReactNode;
    /** The actions on the selected modules; none = no selection (a viewer). */
    bulk?: (selected: string[], drop: (ids: string[]) => void) => ReactNode;
    /** Modules that arrive selected (a link from another page). */
    pick: string[];
    emptyMessage: string;
}) {
    const t = useT()
    const latest = useRef(rows);
    useEffect(() => {latest.current = rows;});
    const spec: LocalSpec<ModuleRow> = {search: row => row.name, sort: {order: row => row.place, ...sort}};
    const list = useIndexList<ModuleRow>({
        table: "event.modules", scope: eventID, hidden, columns, identity: "module", defs: [], defaultSort: {key: "order", dir: "asc"}, rowId: row => row.id, selectable: row => !row.detached,
        fetch: async request => localPage(latest.current, request, spec),
    });
    const {reload, setSelected} = list;
    // Everything a cell draws from: a saved setting, a new version, a removed module.
    const seen = JSON.stringify(rows.map(row => [row.id, row.attachment, row.challenges]));
    useEffect(() => {reload();}, [seen]); // eslint-disable-line react-hooks/exhaustive-deps -- reload is a new function each render
    useEffect(() => {if (pick.length) setSelected(new Set(pick));}, [pick, setSelected]);
    // The row carries the newest data even before the list is read again.
    const fresh = new Map(rows.map(row => [row.id, row]));
    const shown = {...list, rows: list.rows.map(row => fresh.get(row.id) ?? row)};
    const selected = rows.filter(row => !row.detached && list.selected.has(row.id)).map(row => row.id);

    return <IndexTable<ModuleRow> bare list={shown} columns={columns} identity="module" title={t("manage.exercises.sets")} rowId={row => row.id} rowLabel={row => row.name} defs={[]}
        searchLabel={t("manage.exercises.search")} emptyLabel={t("manage.exercises.notFound")} emptyInitialLabel={emptyMessage} errorLabel={t("manage.exercises.loadFailed")} picture="cards"
        actionsLabel={t("manage.exercises.col.actions")} actionsWidth={rowActions ? 56 : undefined} rowActions={rowActions} selectable={row => !row.detached}
        bulk={bulk?.(selected, ids => setSelected(current => new Set([...current].filter(id => !ids.includes(id)))))}
        details={details} current={current} onRowClick={onRowClick} />;
}

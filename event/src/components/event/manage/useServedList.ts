"use client";

import {useEffect, useState} from "react";
import {useQuery, type QueryKey} from "@tanstack/react-query";
import {useIndexList, type ColumnDef, type ListPage, type ListQuery} from "@ui/table/useIndexList";
import type {FilterDef} from "@ui/table/filters";

// The index table over pages the server cuts itself. The rows are read again, quietly, on a period and whenever someone
// invalidates the list's key.
export function useServedList<Row>({queryKey, fetch, refetchInterval, table, scope, columns, identity, defs, rowId, defaultSort = {key: "order", dir: "asc"}, cursor}: {
    queryKey: QueryKey;
    fetch: (query: ListQuery) => Promise<ListPage<Row>>;
    refetchInterval?: number;
    table: string;
    scope: string;
    columns: readonly ColumnDef<Row>[];
    identity: string;
    defs: readonly FilterDef[];
    rowId: (row: Row) => string;
    defaultSort?: {key: string; dir: "asc" | "desc"};
    // A journal that grows while it is read: pages by cursors.
    cursor?: boolean;
}) {
    // When the rows were last read, for the live sign of the page.
    const [updatedAt, setUpdatedAt] = useState(0);
    const stamped = async (query: ListQuery) => {
        const page = await fetch(query);
        setUpdatedAt(Date.now());
        return page;
    };
    const list = useIndexList<Row>({table, scope, columns, identity, defs, defaultSort, rowId, fetch: stamped, cursor});
    // Holds no rows: only the moment they have to be read again. Its first value asks for nothing.
    const tick = useQuery({queryKey: [...queryKey, "tick"], queryFn: () => Date.now(), initialData: 0, staleTime: Infinity, refetchInterval, refetchOnWindowFocus: false}).data;
    const {reload} = list;
    useEffect(() => {if (tick) reload();}, [tick]); // eslint-disable-line react-hooks/exhaustive-deps
    return {...list, updatedAt};
}

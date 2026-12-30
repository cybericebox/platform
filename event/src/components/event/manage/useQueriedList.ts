"use client";

import {useEffect} from "react";
import {useQuery, useQueryClient, type QueryKey} from "@tanstack/react-query";
import {localPage, type LocalSpec} from "@ui/table/localList";
import {useIndexList, type ColumnDef} from "@ui/table/useIndexList";
import type {FilterBag, FilterDef} from "@ui/table/filters";

// The index table over rows the server gives all at once: one query keeps them, the table searches, filters and pages
// them itself and reads them anew whenever the query does.
export function useQueriedList<Row>({queryKey, queryFn, refetchInterval, table, scope, columns, identity, defs, spec, rowId, defaultSort = {key: "order", dir: "asc"}, filter}: {
    queryKey: QueryKey;
    queryFn: () => Promise<Row[]>;
    refetchInterval?: number;
    table: string;
    scope: string;
    columns: readonly ColumnDef<Row>[];
    identity: string;
    defs: readonly FilterDef[];
    spec: LocalSpec<Row>;
    rowId: (row: Row) => string;
    defaultSort?: {key: string; dir: "asc" | "desc"};
    // What the page's own filters leave, where the spec has no match for them.
    filter?: (rows: Row[], bag: FilterBag) => Row[];
}) {
    const queryClient = useQueryClient();
    const query = useQuery({queryKey, queryFn, refetchInterval, refetchOnWindowFocus: false, retry: false});
    const list = useIndexList<Row>({
        table, scope, columns, identity, defs, defaultSort, rowId,
        fetch: async request => {
            const rows = await queryClient.fetchQuery({queryKey, queryFn, staleTime: 2000, retry: false});
            return localPage(filter ? filter(rows, request.bag) : rows, request, spec);
        },
    });
    const updated = query.dataUpdatedAt;
    const {reload} = list;
    useEffect(() => {if (updated) reload();}, [updated]); // eslint-disable-line react-hooks/exhaustive-deps
    return {query, list};
}

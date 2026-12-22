"use client";

import {useEffect, useRef, useState} from "react";
import {useSearchParams} from "next/navigation";
import {MANAGE_PAGE_SIZES} from "./ManageTable";
import {decodeFilter, encodeFilter, filterParams, toTableFilters, type FilterDrafts, type FilterSpec, type TableFilter, type TableSort} from "./tableFilterModel";

// Search, column filters, sort and page of a manage table. All of it lives in
// the address (replaced, not pushed), so a reload, Back and a sent link keep it.
// Search and filter edits apply after a short pause; any change of what is
// listed returns to the first page. A second table on the same page takes a
// `prefix` for its names in the address.
type State = {source: URLSearchParams; search: string; edits: FilterDrafts; sort: TableSort; page: number; pageSize: number};

function readState(query: string, prefix: string, defaultSort: TableSort): State {
    const source = new URLSearchParams(query);
    const key = source.get(`${prefix}sort`);
    const page = Number(source.get(`${prefix}page`));
    const size = Number(source.get(`${prefix}size`));
    return {
        source, search: source.get(`${prefix}q`) ?? "", edits: {},
        sort: key ? {key, desc: source.get(`${prefix}dir`) === "desc"} : {key: defaultSort.key, desc: source.has(`${prefix}dir`) ? source.get(`${prefix}dir`) === "desc" : defaultSort.desc},
        page: Number.isInteger(page) && page > 1 ? page : 1,
        pageSize: MANAGE_PAGE_SIZES.includes(size) ? size : MANAGE_PAGE_SIZES[0],
    };
}

function draftsOf(state: State, specs: FilterSpec[], prefix: string): FilterDrafts {
    const drafts: FilterDrafts = {};
    for (const spec of specs) {
        const draft = state.edits[spec.key] ?? decodeFilter(spec, state.source, prefix);
        if (draft) drafts[spec.key] = draft;
    }
    return drafts;
}

// The names of this table in the address, with their current values.
function ownParams(state: State, search: string, specs: FilterSpec[], defaultSort: TableSort, prefix: string): string {
    const params = new URLSearchParams();
    if (search) params.set(`${prefix}q`, search);
    const drafts = draftsOf(state, specs, prefix);
    for (const spec of specs) for (const [name, value] of encodeFilter(spec, drafts[spec.key], prefix)) params.append(name, value);
    if (state.sort.key !== defaultSort.key) params.set(`${prefix}sort`, state.sort.key);
    if (state.sort.desc !== defaultSort.desc || (state.sort.key !== defaultSort.key && state.sort.desc)) params.set(`${prefix}dir`, state.sort.desc ? "desc" : "asc");
    if (state.page > 1) params.set(`${prefix}page`, String(state.page));
    if (state.pageSize !== MANAGE_PAGE_SIZES[0]) params.set(`${prefix}size`, String(state.pageSize));
    return params.toString();
}

export function useTableState(specs: FilterSpec[], defaultSort: TableSort, {prefix = "", filtersOnly = false}: {prefix?: string; filtersOnly?: boolean} = {}) {
    const address = useSearchParams()?.toString() ?? null;
    const [state, setState] = useState<State>(() => readState(address ?? "", prefix, defaultSort));
    const [debounced, setDebounced] = useState(() => state.search.trim());
    const drafts = draftsOf(state, specs, prefix);
    const filters = toTableFilters(specs, drafts);
    const filtersKey = JSON.stringify(filters);
    const [applied, setApplied] = useState(filtersKey);
    const own = ownParams(state, debounced, specs, defaultSort, prefix);
    // Filters shared by several tables leave the search, sort and page of the address to the tables themselves.
    const names = [...(filtersOnly ? [] : [`${prefix}q`, `${prefix}sort`, `${prefix}dir`, `${prefix}page`, `${prefix}size`]), ...specs.flatMap(spec => filterParams(spec, prefix))];
    const written = useRef(own);
    const latest = useRef({names, specs});
    useEffect(() => {latest.current = {names, specs};});

    // Another link to this page (or Back within it) changed the address: read it again.
    useEffect(() => {
        if (address === null || address !== new URLSearchParams(window.location.search).toString()) return;
        const next = readState(address, prefix, defaultSort);
        const incoming = ownParams(next, next.search.trim(), latest.current.specs, defaultSort, prefix);
        if (incoming === written.current) return;
        written.current = incoming;
        setState(next);
        setDebounced(next.search.trim());
    }, [address]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (own === written.current) return;
        written.current = own;
        const params = new URLSearchParams(window.location.search);
        for (const name of latest.current.names) params.delete(name);
        for (const [name, value] of new URLSearchParams(own)) params.append(name, value);
        const query = params.toString();
        window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
    }, [own]);

    useEffect(() => {
        const next = state.search.trim();
        if (next === debounced) return;
        const id = setTimeout(() => setDebounced(next), 300);
        return () => clearTimeout(id);
    }, [state.search, debounced]);

    useEffect(() => {
        if (filtersKey === applied) return;
        const id = setTimeout(() => setApplied(filtersKey), 300);
        return () => clearTimeout(id);
    }, [filtersKey, applied]);

    return {
        search: state.search, debounced, drafts, filters,
        appliedFilters: JSON.parse(applied) as TableFilter[], appliedKey: applied,
        sort: state.sort, page: state.page, pageSize: state.pageSize,
        active: filters.length,
        filtered: !!debounced || applied !== "[]",
        anyFilter: !!state.search.trim() || filters.length > 0,
        setSearch(search: string) {setState(current => ({...current, search, page: 1}));},
        setDrafts(next: FilterDrafts) {setState(current => ({...current, edits: Object.fromEntries(specs.map(spec => [spec.key, next[spec.key] ?? {}])), page: 1}));},
        setSort(sort: TableSort) {setState(current => ({...current, sort, page: 1}));},
        setPage(page: number) {setState(current => ({...current, page}));},
        setPageSize(pageSize: number) {setState(current => ({...current, pageSize, page: 1}));},
        reset() {
            setState(current => ({...current, source: new URLSearchParams(), search: "", edits: {}, page: 1}));
            setDebounced("");
            setApplied("[]");
        },
    };
}

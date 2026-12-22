import type {TableSort} from "./tableFilterModel";

// The journals sorted by the server: the columns they send as sortBy. Newest first is the order a journal opens with,
// and then nothing is sent; a column the server does not know (a hand-written address) is that order too.
export const newestFirst: TableSort = {key: "time", desc: true};

export function serverSort(sort: TableSort, columns: readonly string[]): TableSort {
    return columns.includes(sort.key) ? sort : newestFirst;
}

export function addSortParams(params: URLSearchParams, sort: TableSort | undefined): void {
    if (!sort || (sort.key === newestFirst.key && sort.desc)) return;
    params.set("sortBy", sort.key);
    params.set("sortDir", sort.desc ? "desc" : "asc");
}

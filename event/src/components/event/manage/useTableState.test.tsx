// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, renderHook} from "@testing-library/react";

vi.mock("next/navigation", () => ({useSearchParams: () => new URLSearchParams(window.location.search)}));

import {useTableState} from "./useTableState";
import {sortRows, type FilterSpec} from "./tableFilterModel";

const specs: FilterSpec[] = [
    {key: "@status", label: "s", kind: "any", options: [{value: "a", label: "A"}, {value: "b", label: "B"}]},
    {key: "team", label: "t", kind: "one", param: "teamId"},
    {key: "@points", label: "p", kind: "number"},
    {key: "at", label: "d", kind: "date", param: "from", toParam: "to"},
];
const table = () => renderHook(() => useTableState(specs, {key: "name", desc: false}));
const address = () => new URLSearchParams(window.location.search);

describe("table state in the address", () => {
    beforeEach(() => window.history.replaceState(null, "", "/manage/x?tab=keep"));
    afterEach(cleanup);

    it("writes search, filters, sort and page, and keeps what is not its own", async () => {
        const {result} = table();
        act(() => result.current.setDrafts({"@status": {values: ["a", "b"]}, team: {values: ["t1"]}, "@points": {op: "between", from: "1", to: "9"}, at: {from: "2026-09-29T10:00"}}));
        act(() => result.current.setSort({key: "points", desc: true}));
        act(() => result.current.setPage(3));
        expect(address().getAll("f.@status")).toEqual(["a", "b"]);
        expect(address().get("teamId")).toBe("t1");
        expect(address().get("f.@points")).toBe("between:1:9");
        expect(address().get("from")).toBe(new Date("2026-09-29T10:00").toISOString().replace(".000Z", "Z"));
        expect([address().get("sort"), address().get("dir"), address().get("page"), address().get("tab")]).toEqual(["points", "desc", "3", "keep"]);
    });

    it("reads a sent link and returns to the first page on a new filter", () => {
        window.history.replaceState(null, "", "/manage/x?q=ol&teamId=t1&f.%40points=gt%3A5&sort=name&dir=desc&page=4&size=50");
        const {result} = table();
        expect(result.current.search).toBe("ol");
        expect(result.current.filtered).toBe(true);
        expect(result.current.appliedFilters).toEqual([{Key: "team", Op: "any", Values: ["t1"]}, {Key: "@points", Op: "range", Type: "number", From: 5, FromExclusive: true}]);
        expect([result.current.sort, result.current.page, result.current.pageSize]).toEqual([{key: "name", desc: true}, 4, 50]);
        act(() => result.current.setDrafts({}));
        expect(result.current.page).toBe(1);
        expect(address().has("teamId")).toBe(false);
    });

    it("clears everything it owns on reset", () => {
        window.history.replaceState(null, "", "/manage/x?tab=keep&q=ol&teamId=t1");
        const {result} = table();
        act(() => result.current.reset());
        expect(window.location.search).toBe("?tab=keep");
    });

    it("reads the address again when a link changes it", () => {
        const {result, rerender} = table();
        window.history.replaceState(null, "", "/manage/x?teamId=t2");
        rerender();
        expect(result.current.drafts).toEqual({team: {values: ["t2"]}});
    });
});

describe("sortRows", () => {
    const rows = [{n: "б", p: 2}, {n: "а", p: null}, {n: "в", p: 1}];
    const value = (row: typeof rows[number], key: string) => key === "n" ? row.n : row.p;

    it("sorts text and numbers both ways with empty values last", () => {
        expect(sortRows(rows, {key: "n", desc: false}, value).map(row => row.n)).toEqual(["а", "б", "в"]);
        expect(sortRows(rows, {key: "p", desc: false}, value).map(row => row.p)).toEqual([1, 2, null]);
        expect(sortRows(rows, {key: "p", desc: true}, value).map(row => row.p)).toEqual([2, 1, null]);
    });
});

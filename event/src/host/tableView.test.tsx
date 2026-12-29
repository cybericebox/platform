// @vitest-environment jsdom
import {cleanup, renderHook, waitFor} from "@testing-library/react";
import {afterEach, describe, expect, it, vi} from "vitest";
import {useTableView} from "@ui/table/view";

const getTablePrefs = vi.fn(async () => ({ColumnOrder: ["name", "role"], Hidden: [], ColumnWidths: {role: 200}, Sort: null, PageSize: 0}));
vi.mock("@host/api/tablePrefs", () => ({getTablePrefs: () => getTablePrefs(), putTablePrefs: vi.fn(async () => ({})), deleteTablePrefs: vi.fn(async () => {})}));

afterEach(() => {cleanup(); getTablePrefs.mockClear(); window.localStorage.clear();});

describe("useTableView", () => {
    it("reads the server view once, however often the page rebuilds its columns", async () => {
        const hook = renderHook(({keys}) => useTableView({table: "t", allKeys: [...keys], identity: "name", defaultCols: keys}), {initialProps: {keys: ["name", "role"]}});
        await waitFor(() => expect(hook.result.current.view.widths).toEqual({role: 200}));
        hook.rerender({keys: ["name", "role"]});
        hook.rerender({keys: ["name", "role"]});
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(getTablePrefs).toHaveBeenCalledTimes(1);
    });
    it("applies the same answer to a column that appears, without asking again", async () => {
        const hook = renderHook(({keys}) => useTableView({table: "t", allKeys: keys, identity: "name", defaultCols: keys}), {initialProps: {keys: ["name", "role"]}});
        await waitFor(() => expect(getTablePrefs).toHaveBeenCalledTimes(1));
        hook.rerender({keys: ["name", "role", "extra"]});
        await waitFor(() => expect(hook.result.current.cols).toContain("extra"));
        expect(getTablePrefs).toHaveBeenCalledTimes(1);
        expect(hook.result.current.view.widths).toEqual({role: 200});
    });
});

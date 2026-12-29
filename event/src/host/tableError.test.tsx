// @vitest-environment jsdom
import {act, cleanup, render, renderHook, screen, waitFor} from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import {useIndexList, type ColumnDef, type ListPage} from "@ui/table/useIndexList";
import {IndexTable} from "@ui/table/IndexTable";
import {confirmServiceUnavailable, reportServiceAvailable, reportServiceUnavailable} from "@/utils/serviceStatus";

vi.mock("next/navigation", () => ({useSearchParams: () => new URLSearchParams(), useRouter: () => ({push: vi.fn()})}));
vi.mock("@host/api/tablePrefs", () => ({getTablePrefs: () => Promise.resolve(null), putTablePrefs: vi.fn(), deleteTablePrefs: vi.fn()}));
afterEach(cleanup);

type Row = {ID: string};
const columns: ColumnDef<Row>[] = [{key: "name", label: "Назва", width: 200, sort: "name", cell: row => row.ID}];

it("keeps the error on screen while the same request is read again by itself", async () => {
    const answers: {resolve: (page: ListPage<Row>) => void; reject: (cause: Error) => void}[] = [];
    const fetch = () => new Promise<ListPage<Row>>((resolve, reject) => {answers.push({resolve, reject});});
    const {result} = renderHook(() => useIndexList<Row>({table: "event.test.error", columns, identity: "name", defs: [], defaultSort: {key: "name", dir: "asc"}, rowId: row => row.ID, fetch}));
    await waitFor(() => expect(answers).toHaveLength(1));
    await act(async () => {answers[0].reject(new Error("timeout"));});
    expect(result.current.error).not.toBeNull();

    // A period or a signal reads again: the error stays while the answer is awaited, also when it fails again.
    act(() => result.current.reload());
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(result.current.error).not.toBeNull();
    expect(result.current.loading).toBe(false);
    await act(async () => {answers[1].reject(new Error("timeout"));});
    expect(result.current.error).not.toBeNull();

    // The button: the loader, then the rows.
    act(() => result.current.retry());
    await waitFor(() => expect(answers).toHaveLength(3));
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(true);
    await act(async () => {answers[2].resolve({Items: [{ID: "1"}], Total: 1});});
    expect(result.current.rows).toHaveLength(1);
});

it("does not go back to the loader when a single failed call turns out to be no outage", async () => {
    const answers: {resolve: (page: ListPage<Row>) => void; reject: (cause: Error) => void}[] = [];
    const fetch = () => new Promise<ListPage<Row>>((resolve, reject) => {answers.push({resolve, reject});});
    function Page() {
        const list = useIndexList<Row>({table: "event.test.blip", columns, identity: "name", defs: [], defaultSort: {key: "name", dir: "asc"}, rowId: row => row.ID, fetch});
        return <IndexTable<Row> list={list} columns={columns} identity="name" title="Список" rowId={row => row.ID} rowLabel={row => row.ID} defs={[]}
            searchLabel="Пошук" emptyLabel="Нічого" emptyInitialLabel="Порожньо" errorLabel="Помилка" actionsLabel="Дії" />;
    }
    render(<Page />);
    await waitFor(() => expect(answers).toHaveLength(1));
    await act(async () => {answers[0].reject(new Error("timeout"));});
    const retry = () => screen.queryByRole("button", {name: "Спробувати ще раз"});
    expect(retry()).not.toBeNull();

    // One read timed out, the probe then answered: nothing is read again, the error stays.
    await act(async () => {reportServiceUnavailable(); reportServiceAvailable();});
    expect(answers).toHaveLength(1);
    expect(retry()).not.toBeNull();

    // A real outage that ended: read again quietly, the error stays until the rows come.
    await act(async () => {reportServiceUnavailable(); confirmServiceUnavailable(); reportServiceAvailable();});
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(retry()).not.toBeNull();
    await act(async () => {answers[1].resolve({Items: [{ID: "рядок"}], Total: 1});});
    expect(retry()).toBeNull();
    expect(screen.getByText("рядок")).toBeTruthy();
});

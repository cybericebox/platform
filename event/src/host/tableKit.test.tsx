// @vitest-environment jsdom
import {cleanup, render, screen, waitFor} from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import {IndexTable} from "@ui/table/IndexTable";
import {useIndexList, type ColumnDef} from "@ui/table/useIndexList";

vi.mock("next/navigation", () => ({useSearchParams: () => new URLSearchParams(), useRouter: () => ({push: vi.fn()})}));
vi.mock("@host/api/tablePrefs", () => ({getTablePrefs: () => Promise.resolve(null), putTablePrefs: vi.fn(), deleteTablePrefs: vi.fn()}));
afterEach(cleanup);

type Row = {ID: string; Name: string};
const columns: ColumnDef<Row>[] = [{key: "name", label: "Назва", width: 200, sort: "name", cell: row => row.Name}];
function Page() {
    const list = useIndexList<Row>({table: "event.test", columns, identity: "name", defs: [], defaultSort: {key: "name", dir: "asc"}, rowId: row => row.ID, fetch: async () => ({Items: [{ID: "1", Name: "Перший"}], Total: 1})});
    return <IndexTable<Row> list={list} columns={columns} identity="name" title="Список" rowId={row => row.ID} rowLabel={row => row.Name} defs={[]}
        searchLabel="Пошук" emptyLabel="Нічого" emptyInitialLabel="Порожньо" errorLabel="Помилка" actionsLabel="Дії" />;
}

it("draws the shared index table with the event site's controls and the shared texts", async () => {
    const {container} = render(<Page />);
    await waitFor(() => expect(screen.getByText("Перший")).toBeTruthy());
    expect(container.querySelector("table.ib-table")).not.toBeNull();
    expect(screen.getByRole("searchbox", {name: "Пошук"})).toBeTruthy();
    expect(screen.getByRole("button", {name: "Колонки"})).toBeTruthy();
    expect(screen.getByText("Усього: 1")).toBeTruthy();
});

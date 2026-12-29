"use client";

import {downloadedToast} from "@/components/ui/feedback";
import {useEffect, useState, type MutableRefObject, type ReactNode} from "react";
import type {QueryKey} from "@tanstack/react-query";
import {MoreHorizontal, Plus, type LucideIcon} from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import type {FilterDef} from "@ui/table/filters";
import {IndexTable} from "@ui/table/IndexTable";
import type {ColumnDef, ListPage, ListQuery} from "@ui/table/useIndexList";
import {PageMenu, type PageMenuItem} from "@host/components/ui/page-menu";
import {saveCsv} from "@host/lib/csv";
import {PageAction} from "@/components/event/manage/PageLine";
import {useExportGate} from "@/components/event/manage/managerContext";
import {useServedList} from "@/components/event/manage/useServedList";
import {useT} from "@/i18n/useT";

export type AddItem = {label: string; onSelect: () => void; icon?: LucideIcon};

// How a list changes what it shows before the server answers, and reads it anew.
export type ListHandle = {patch: (id: string, part: object) => void; reload: () => void};

// One of the two lists of the page («Команди», «Учасники»): the server searches, filters, sorts and cuts the pages. The
// rare actions, the export and «Додати» stand in the line of the page.
export function PeopleList<Row>({table, scope, columns, identity, title, rowId, rowLabel, fetch, queryKey, defs, problem, onRows, handleRef, emptyLabel, emptyInitialLabel, menuItems, canExport, add, rowActions, details, current}: {
    table: string; scope: string; columns: ColumnDef<Row>[]; identity: string; title: string;
    rowId: (row: Row) => string; rowLabel: (row: Row) => string; fetch: (query: ListQuery) => Promise<ListPage<Row>>; queryKey: QueryKey; defs: FilterDef[];
    // How many rows need attention in all, and whether only they are shown.
    problem: {on: boolean; count: number; set: (on: boolean) => void};
    onRows?: (rows: Row[], total: number) => void; handleRef: MutableRefObject<ListHandle | null>;
    emptyLabel: string; emptyInitialLabel: string;
    menuItems: PageMenuItem[]; canExport: boolean; add: AddItem[]; rowActions: (row: Row) => ReactNode;
    // The details of the chosen row (null: none) and its id, which stays marked.
    details: ReactNode; current: string | null;
}) {
    const t = useT()
    const gate = useExportGate();
    // «З проблемою» is part of what is asked for, so it is part of the view's scope.
    const list = useServedList<Row>({queryKey, fetch, table, scope: problem.on ? `${scope}:attention` : scope, columns, identity, defs, defaultSort: {key: identity, dir: "asc"}, rowId});
    const view = {
        ...list,
        filtered: list.filtered || problem.on,
        resetFilters: () => {list.resetFilters(); problem.set(false);},
    };
    useEffect(() => {
        handleRef.current = {patch: (id, part) => list.patch(id, part as Partial<Row>), reload: list.reload};
    });
    const total = list.total ?? 0;
    useEffect(() => {onRows?.(list.rows, total);}, [list.rows, total]); // eslint-disable-line react-hooks/exhaustive-deps
    async function exportRows() {
        const cols = list.cols.map(key => columns.find(column => column.key === key)!).filter(column => column?.text);
        const all = await list.allRows();
        saveCsv([cols.map(column => column.label), ...all.map(row => cols.map(column => column.text!(row)))], `${table.replace("event.", "")}.csv`);
        downloadedToast(t);
    }
    const [menuOpen, setMenuOpen] = useState(false);
    const primary = (label: string, onClick?: () => void, Icon: LucideIcon = Plus) => <button className="ib-btn ib-btn--primary" type="button" onClick={onClick}><Icon size={16} aria-hidden="true" />{label}</button>;

    return <>
        <PageAction>
            <PageMenu onExport={canExport ? async () => {await gate(exportRows)();} : undefined} disabled={total === 0} items={menuItems} />
            {add.length === 1 && primary(t("manage.people.add"), add[0].onSelect)}
            {add.length > 1 && <DropdownMenu.Root open={menuOpen} onOpenChange={setMenuOpen} modal={false}>
                <DropdownMenu.Trigger asChild>{primary(t("manage.people.add"))}</DropdownMenu.Trigger>
                <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox" sideOffset={6} align="end" collisionPadding={16}>
                    {add.map(item => <DropdownMenu.Item key={item.label} className="ib-listbox__opt" onSelect={item.onSelect}>{item.icon && <item.icon size={16} aria-hidden="true" />}{item.label}</DropdownMenu.Item>)}
                </DropdownMenu.Content></DropdownMenu.Portal>
            </DropdownMenu.Root>}
        </PageAction>
        <IndexTable<Row> bare ownCards details={details} current={current} list={view} columns={columns} identity={identity} title={title} rowId={rowId} rowLabel={rowLabel} defs={defs}
            emptyAction={add.length > 0 && <button className="ib-btn ib-btn--primary" type="button" onClick={() => add.length === 1 ? add[0].onSelect() : setMenuOpen(true)}><Plus size={16} aria-hidden="true" />{t("manage.people.add")}</button>}
            searchLabel={t("manage.people.search.label")} emptyLabel={emptyLabel} emptyInitialLabel={emptyInitialLabel} errorLabel={t("manage.people.loadError")}
            actionsLabel={t("manage.people.col.action")} actionsWidth={56} rowActions={rowActions}
            toolbarEnd={(problem.count > 0 || problem.on) && <button className="ib-btn people-problem" type="button" aria-pressed={problem.on} onClick={() => {problem.set(!problem.on); list.goToPage(1);}}>{t("manage.people.problem", {count: problem.count})}</button>} />
    </>;
}

export function RowMenu({name, items}: {name: string; items: (AddItem | false | null | undefined)[]}) {
    const t = useT()
    const shown = items.filter((item): item is AddItem => !!item);
    return <DropdownMenu.Root>
        <DropdownMenu.Trigger className="ib-icon-btn ib-icon-btn--sm" type="button" aria-label={t("manage.people.menu", {name})}><MoreHorizontal size={18} aria-hidden="true" /></DropdownMenu.Trigger>
        <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox" sideOffset={6} align="end" collisionPadding={16}>
            {shown.map(item => <DropdownMenu.Item key={item.label} className="ib-listbox__opt" onSelect={item.onSelect}>{item.label}</DropdownMenu.Item>)}
        </DropdownMenu.Content></DropdownMenu.Portal>
    </DropdownMenu.Root>;
}

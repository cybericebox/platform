"use client";

import {ownEscape} from "@ui/controls/own-escape";
import { useT } from "@/i18n/useT"
import {createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode} from "react";
import {EventLoadError} from "@/components/event/EventLoadError";
import {Search} from "lucide-react";
import type {PublicEventInfo} from "@/types/publicEventInfo";
import {EventBrandLogo} from "@/components/event/EventBrandLogo";
import {EventLoading} from "@/components/event/EventLoading";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventSelect} from "@/components/ui/EventSelect";
import type {EmptyKind} from "@ui/state-pictures/StatePicture";
import "./manageTable.css";

// The admin table pattern for manage lists: a toolbar, a fixed-height scroll
// area with a sticky header, and a footer with the total, the page and the
// page size. Loading, error and empty states render centered in the scroll
// area, so the block never changes size.

export const MANAGE_PAGE_SIZES = [25, 50, 100];

// Cursor paging with a known total: pages are walked one by one, and the
// total gives "page X of Y". Any filter change restarts from the first page.
type CursorPages = {cursors: Array<string | null>; index: number; pageSize: number};

export function useCursorPages(initialPageSize = MANAGE_PAGE_SIZES[0]) {
    const [state, setState] = useState<CursorPages>({cursors: [null], index: 0, pageSize: initialPageSize});
    const next = useCallback((nextCursor: string | undefined) => {
        if (nextCursor) setState(current => ({...current, cursors: [...current.cursors.slice(0, current.index + 1), nextCursor], index: current.index + 1}));
    }, []);
    const previous = useCallback(() => setState(current => ({...current, index: Math.max(0, current.index - 1)})), []);
    const reset = useCallback(() => setState(current => current.index === 0 && current.cursors.length === 1 ? current : {...current, cursors: [null], index: 0}), []);
    const setPageSize = useCallback((pageSize: number) => setState({cursors: [null], index: 0, pageSize}), []);
    return {cursor: state.cursors[state.index] ?? null, page: state.index + 1, pageSize: state.pageSize, next, previous, reset, setPageSize};
}

export function ManageTableSearch({value, onChange, label}: {value: string; onChange: (value: string) => void; label: string}) {
    return <label className="ib-input-wrap ib-input-wrap--search event-manage-table__search">
        <Search aria-hidden="true" />
        <input {...(value ? ownEscape : {})} className="ib-input" type="search" placeholder={label} aria-label={label} autoComplete="off" value={value} maxLength={100}
            onChange={event => onChange(event.target.value)}
            onKeyDown={event => {if (event.key === "Escape" && value) {event.stopPropagation(); onChange("");}}} />
    </label>;
}

export type ManageTableState = "loading" | "error" | "empty" | "ready";

// The table, its header row and the footer always render; loading, error and
// empty states fill the body area under the header, centered.
export function ManageTable({event, state, loadingLabel, emptyMessage, emptyPicture, onReset, errorMessage, onRetry, error, busy = false, cards = false, fit = false, label, toolbar, footer, total, head, children}: {
    event: PublicEventInfo;
    state: ManageTableState;
    loadingLabel: string;
    emptyMessage: string;
    // A whole section with nothing in it yet; leave out for a search or filter without results.
    // What an empty table draws: what is missing, or "search" when a search or the person's filters found nothing.
    emptyPicture: EmptyKind;
    // Offered under an empty result of filters: puts them back to the defaults.
    onReset?: () => void;
    errorMessage: string;
    onRetry: () => void;
    error?: unknown;
    busy?: boolean;
    // On a narrow block every row becomes a card: each cell under its column name (see manageTable.css).
    cards?: boolean;
    // The block is as tall as its rows (a log that grows) instead of filling the page: no empty field under the last row.
    fit?: boolean;
    // Names the scroll region; the loading line stands in until a page gives its own.
    label?: string;
    toolbar?: ReactNode;
    footer?: ReactNode;
    // A table that is never paged: its foot says how many rows it holds.
    total?: number;
    head: ReactNode;
    children?: ReactNode;
}) {
    const t = useT()
    const ready = state === "ready";
    const scrollRef = useRef<HTMLDivElement>(null);
    const sectionRef = useRef<HTMLElement>(null);
    // Full height: the block fills the page's scroll area below whatever sits
    // above it (page header, tabs), so rows scroll inside while the column
    // headers, toolbar and pagination stay in view. The CSS min-height keeps
    // short viewports usable (the page scrolls then).
    useEffect(() => {
        const section = sectionRef.current;
        const page = section?.closest<HTMLElement>(".ib-admin-shell__scroll");
        if (!section || !page || typeof ResizeObserver === "undefined") return;
        const update = () => {
            const pageStyle = getComputedStyle(page);
            const holder = section.parentElement;
            const after = holder ? parseFloat(getComputedStyle(holder).paddingBottom) || 0 : 0;
            const top = section.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop;
            const height = Math.floor(page.clientHeight - top - (parseFloat(pageStyle.paddingBottom) || 0) - after);
            const value = `${Math.max(0, height)}px`;
            if (section.style.getPropertyValue("--event-manage-table-fill") !== value) section.style.setProperty("--event-manage-table-fill", value);
        };
        update();
        const observer = new ResizeObserver(update);
        observer.observe(page);
        if (section.parentElement) observer.observe(section.parentElement);
        return () => observer.disconnect();
    }, []);
    // States sit in a sticky layer as wide as the visible scroll area, so
    // they stay centered when a narrow screen scrolls the table sideways.
    useEffect(() => {
        const scroll = scrollRef.current;
        if (!scroll || typeof ResizeObserver === "undefined") return;
        const update = () => scroll.style.setProperty("--event-manage-table-view", `${scroll.clientWidth}px`);
        update();
        const observer = new ResizeObserver(update);
        observer.observe(scroll);
        return () => observer.disconnect();
    }, []);
    // Card rows label each cell with its column header; the labels follow every render of the rows.
    useLayoutEffect(() => {
        const table = scrollRef.current?.querySelector("table");
        if (!cards || !table) return;
        // A header's help bubble is not part of its name; a column named only for screen readers (actions, a toggle)
        // gets no label, its cell takes the whole card width.
        const names = [...table.querySelectorAll("thead tr:last-child th")].map(cell => {
            const copy = cell.cloneNode(true) as Element;
            copy.querySelectorAll(".ib-tip__bubble,[role='tooltip'],.sr-only").forEach(bubble => bubble.remove());
            return (copy.textContent ?? "").trim();
        });
        for (const row of table.querySelectorAll("tbody tr")) {
            [...row.children].forEach((cell, index) => {
                // A cell across columns (an opened detail) has no column name.
                const name = (cell as HTMLTableCellElement).colSpan > 1 ? "" : names[index] ?? "";
                if (cell.getAttribute("data-label") !== name) cell.setAttribute("data-label", name);
            });
        }
    });
    return <section ref={sectionRef} className={`event-manage-table${cards ? " event-manage-table--cards" : ""}${fit ? " event-manage-table--fit" : ""}`}>
        {toolbar && <div className="event-manage-table__toolbar">{toolbar}</div>}
        <div ref={scrollRef} className="event-manage-table__scroll" role="region" tabIndex={0} aria-label={label ?? loadingLabel} aria-busy={state === "loading" || busy}>
            <table className={ready ? busy ? "is-busy" : undefined : "is-state"}>
                <thead>{head}</thead>
                {ready ? children : <tbody><tr><td className="event-manage-table__state" colSpan={1000}><div className="event-manage-table__state-view">
                    {state === "loading" ? <EventLoading event={event} label={loadingLabel} />
                        : state === "error" ? <EventLoadError message={errorMessage} onRetry={onRetry} error={error} />
                            : <EmptyState message={emptyMessage} picture={emptyPicture}
                                action={onReset && <button className="ib-btn ib-btn--sm" type="button" onClick={onReset}>{t("common.resetFilters")}</button>} />}
                </div></td></tr></tbody>}
            </table>
        </div>
        {footer ? <NoRows.Provider value={state === "loading" || state === "error"}>{footer}</NoRows.Provider> : (total !== undefined && state !== "loading" && <div className="event-manage-table__footer"><div className="event-manage-table__meta"><span>{t("manage.table.total", {count: total})}</span></div></div>)}
    </section>;
}

// The table has no rows to count while it loads or after a failed load: its foot claims no number.
const NoRows = createContext(false);

export function ManageTablePagination({event, page, pageSize, total, hasNext, busy = false, onPrevious, onNext, onPageSize, extra}: {
    event: PublicEventInfo;
    page: number;
    pageSize: number;
    total: number;
    hasNext: boolean;
    busy?: boolean;
    onPrevious: () => void;
    onNext: () => void;
    onPageSize: (size: number) => void;
    // What this list has besides its pages; it stands before the page buttons.
    extra?: ReactNode;
}) {
    const t = useT()
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const unknown = useContext(NoRows);
    // Always the whole foot, also for one page: the total and the page on the left, the page buttons exactly in the
    // middle, the size on the right.
    return <div className="event-manage-table__footer">
        <div className="event-manage-table__foot">
            <div className="event-manage-table__meta">
                <span>{t("manage.table.total", {count: unknown ? "—" : total})}</span>
                {!unknown && <span>{t("manage.table.page", {page, pages})}</span>}
                <span className="event-manage-table__busy">{busy && <span role="status" aria-label={t("manage.table.updating")}><EventBrandLogo event={event} className="event-loading-logo" size={16} /></span>}</span>
            </div>
            <div className="event-manage-table__pager">
                <button className="ib-btn" type="button" disabled={busy || unknown || page <= 1} onClick={onPrevious}>{t("manage.table.previous")}</button>
                <button className="ib-btn" type="button" disabled={busy || unknown || !hasNext} onClick={onNext}>{t("manage.table.next")}</button>
            </div>
            <div className="event-manage-table__size">
                {extra}
                <span>{t("manage.table.perPage")}</span>
                <EventSelect className="event-manage-table__size-select" ariaLabel={t("manage.table.perPage")} value={String(pageSize)} disabled={busy}
                    options={MANAGE_PAGE_SIZES.map(size => ({value: String(size), label: String(size)}))} onValueChange={value => onPageSize(Number(value))} />
            </div>
        </div>
    </div>;
}

// A list the browser already holds, paged where it is shown: the rows of the page and the foot of the table.
export function useLocalPages<T>(event: PublicEventInfo, rows: T[], extra?: ReactNode) {
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(MANAGE_PAGE_SIZES[0]);
    const pages = Math.max(1, Math.ceil(rows.length / pageSize));
    const current = Math.min(page, pages);
    return {
        shown: rows.slice((current - 1) * pageSize, current * pageSize),
        footer: <ManageTablePagination extra={extra} event={event} page={current} pageSize={pageSize} total={rows.length} hasNext={current < pages}
            onPrevious={() => setPage(current - 1)} onNext={() => setPage(current + 1)} onPageSize={size => {setPageSize(size); setPage(1);}} />,
    };
}

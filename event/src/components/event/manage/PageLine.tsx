"use client";

import Link from "next/link";
import {createContext, useCallback, useContext, useEffect, useState, type ReactNode} from "react";
import {createPortal} from "react-dom";
import {useT} from "@/i18n/useT";
import {PageTitleContext} from "../pageTitle";
import {menuPlace, visibleMenu, type MenuViewer} from "./managerMenu";
import "./pageLine.css";

type Slots = {tabs: HTMLElement | null; action: HTMLElement | null; name: HTMLElement | null; named: boolean; claim: () => () => void};
const none = {tabs: null, action: null, name: null, named: false, claim: () => () => undefined};
const LineContext = createContext<Slots>(none);
export {PageTitleContext};

// The line at the top of every page: its name on the left, the tabs of its menu item (or the page's own) after the
// name, its action on the right. On a phone the header says the name, so the line holds the rest.
export function PageLine({pathname, viewer, solo = false, title, gone = false, children}: {pathname: string; viewer?: MenuViewer; solo?: boolean; title?: string; /** No page here (a 404): the line is not shown. */ gone?: boolean; children: ReactNode}) {
    const t = useT()
    const [own, setOwn] = useState<HTMLDivElement | null>(null);
    const [slot, setSlot] = useState<HTMLDivElement | null>(null);
    const [name, setName] = useState<HTMLSpanElement | null>(null);
    // A page that knows a better name than the menu (its own title) claims the heading.
    const [claims, setClaims] = useState(0);
    const claim = useCallback(() => {setClaims(count => count + 1); return () => setClaims(count => count - 1);}, []);
    const place = menuPlace(pathname);
    const item = viewer && place ? visibleMenu(viewer).groups.flatMap(group => group.items).find(entry => entry.id === place.item.id) ?? place.item : place?.item;
    const pages = (item?.tabs ?? []);
    // The page of one template takes the line for itself: the way back stands where the tabs of its list stood, and
    // the name of the template heads its editor.
    const editor = /^\/manage\/notifications\/templates\/(email|site)\/./.test(pathname);
    const tabs = !editor && pages.length > 1 ? pages : [];
    const named = !editor && !!title;
    const slots: Slots = {tabs: tabs.length ? null : own, action: slot, name, named, claim};
    return <LineContext.Provider value={slots}>
        <div className="event-page-line" hidden={gone}>
            {/* The page's own name goes into a leaf of its own: a portal must not share an element with React's text. */}
            {named && <h1 className="event-page-line__name">{claims ? null : <span>{title}</span>}<span ref={setName} /></h1>}
            {tabs.length > 0
                ? <nav className="event-page-line__tabs" aria-label={item!.label()}>
                    {tabs.map(tab => <Link key={tab.href} href={tab.href} aria-current={tab.href === place!.tab.href ? "page" : undefined}>{solo && tab.soloLabel ? tab.soloLabel() : tab.label()}</Link>)}
                </nav>
                : <div ref={setOwn} className="event-page-line__own" />}
            <div ref={setSlot} className="event-page-line__actions" aria-label={t("manage.shell.pageActions")} role="group" />
        </div>
        {children}
    </LineContext.Provider>;
}

// The name of a page. The line shows the menu's one; `own` puts this text there instead. A page drawn without the line
// keeps a heading for screen readers.
export function PageName({own = false, back, children}: {own?: boolean; /** The way back, left of the name. */ back?: ReactNode; children: ReactNode}) {
    const {name, named, claim} = useContext(LineContext);
    useEffect(() => own && named ? claim() : undefined, [own, named, claim]);
    const tell = useContext(PageTitleContext);
    const title = own && typeof children === "string" ? children : null;
    useEffect(() => {
        if (title === null) return;
        tell(title);
        return () => tell(null);
    }, [title, tell]);
    if (!named) return <h1 className="ib-sr">{children}</h1>;
    return own && name ? createPortal(<>{back}<span>{children}</span></>, name) : null;
}

// The page's one action. A button that submits a form names it (form="…"): it may stand outside the form.
export function PageAction({children}: {children: ReactNode}) {
    const slot = useContext(LineContext).action;
    return slot ? createPortal(children, slot) : <div className="event-manage-savebar">{children}</div>;
}

// A page's own tabs, in the line when there is one, else where the page puts them.
export function PageTabs({children}: {children: ReactNode}) {
    const slot = useContext(LineContext).tabs;
    return slot ? createPortal(children, slot) : <>{children}</>;
}


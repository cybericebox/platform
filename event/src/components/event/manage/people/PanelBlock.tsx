"use client";

import {useState, type ReactNode} from "react";
import {ChevronRight, type LucideIcon} from "lucide-react";

const storageKey = (id: string) => `cib.fold.panel-${id}`;

function stored(id: string, closed: boolean): boolean {
    try {
        const kept = typeof window === "undefined" ? null : window.localStorage.getItem(storageKey(id));
        return kept === null ? !closed : kept !== "0";
    } catch {return !closed;}
}

/** One block of the details: it folds by its title, this browser remembers it, and folded it says its sum. */
export function PanelBlock({id, icon: Icon, title, sum, action, closed = false, children}: {id: string; icon: LucideIcon; title: string; sum?: string; action?: ReactNode; /** Folded until the person opens it. */ closed?: boolean; children: ReactNode}) {
    const [open, setOpen] = useState(() => stored(id, closed));
    function toggle() {
        setOpen(!open);
        try {window.localStorage.setItem(storageKey(id), open ? "0" : "1");} catch {/* the panel works without it */}
    }
    return <section className="people-block">
        <header className="people-block__head">
            <h3><button type="button" aria-expanded={open} onClick={toggle}>
                <ChevronRight className="people-block__arrow" size={16} aria-hidden="true" /><Icon size={16} aria-hidden="true" />
                <span>{!open && sum ? `${title} · ${sum}` : title}</span>
            </button></h3>
            {open && action}
        </header>
        {open && <div className="people-block__body">{children}</div>}
    </section>;
}

"use client";

import {useState, type ReactNode} from "react";
import {ChevronRight} from "lucide-react";
import "./fold.css";

const storageKey = (id: string) => `cib.fold.${id}`;

function stored(id: string): boolean | null {
    try {const value = window.localStorage.getItem(storageKey(id)); return value === null ? null : value === "1";}
    catch {return null;}
}

// A secondary block folded into one line with an arrow; this browser remembers whether it was left open.
// `open` holds it open (a search that looks inside) without changing what is remembered.
export function Fold({id, title, open: held, defaultOpen = false, className = "", children}: {
    id: string; title: string; open?: boolean; defaultOpen?: boolean; className?: string; children: ReactNode;
}) {
    const [open, setOpen] = useState(() => (typeof window === "undefined" ? null : stored(id)) ?? defaultOpen);
    return <details className={`event-fold${className ? ` ${className}` : ""}`} open={held || open}
        onToggle={event => {
            const next = event.currentTarget.open;
            if (held || next === open) return;
            setOpen(next);
            try {window.localStorage.setItem(storageKey(id), next ? "1" : "0");} catch {/* the page works without it */}
        }}>
        <summary><ChevronRight size={16} aria-hidden="true" /><span>{title}</span></summary>
        <div className="event-fold__body">{children}</div>
    </details>;
}

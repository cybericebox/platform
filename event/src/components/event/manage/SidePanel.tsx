"use client";

import {useEffect, useId, useRef, useState, type ReactNode} from "react";
import {ChevronDown} from "lucide-react";
import "./sidePanel.css";

/** The switch of tabs at the head of a side panel: the whole width, always on top; the settings pass under it blurred. */
export function PanelSwitch<T extends string>({label, value, options, onChange, controls, className = ""}: {
    label: string; value: T; options: readonly {value: T; label: string}[]; onChange: (value: T) => void;
    /** The id of what each half shows. */
    controls?: (value: T) => string; className?: string;
}) {
    return <div className={`event-panel-head${className ? ` ${className}` : ""}`}>
        <div className="ib-seg ib-seg--block" role="group" aria-label={label}>
            {options.map(option => <button key={option.value} type="button" aria-pressed={value === option.value} aria-controls={controls?.(option.value)} onClick={() => onChange(option.value)}>{option.label}</button>)}
        </div>
    </div>;
}

const stored = (key: string) => {
    try {return window.localStorage.getItem(key);} catch {return null;}
};

/**
 * A group of settings under its name, folded by pressing the name; the browser remembers which. A folded group that gets
 * an error opens itself. `aside` stands on the line of the name and stays in sight when folded.
 */
export function PanelGroup({id, title, aside, defaultOpen = true, className = "", children}: {
    /** The name under which the state is remembered. */
    id: string; title: string; aside?: ReactNode; defaultOpen?: boolean; className?: string; children: ReactNode;
}) {
    const key = `cib_panel_group:${id}`;
    const bodyID = useId();
    const titleID = useId();
    const [open, setOpen] = useState(() => {
        const kept = typeof window === "undefined" ? null : stored(key);
        return kept === null ? defaultOpen : kept === "1";
    });
    const body = useRef<HTMLDivElement>(null);
    const failed = useRef(false);
    useEffect(() => {
        const bad = !!body.current?.querySelector('[aria-invalid="true"], .event-content-editor__field-error');
        if (bad && !failed.current) setOpen(true);
        failed.current = bad;
    });
    const toggle = () => {
        setOpen(!open);
        try {window.localStorage.setItem(key, open ? "0" : "1");} catch {/* The group still folds. */}
    };
    return <section className={`event-page-group${className ? ` ${className}` : ""}`} aria-labelledby={titleID}>
        <div className="event-page-group__head">
            <h3><button type="button" id={titleID} className="event-page-group__toggle" aria-expanded={open} aria-controls={bodyID} onClick={toggle}><ChevronDown size={16} aria-hidden="true" />{title}</button></h3>
            {aside}
        </div>
        <div ref={body} id={bodyID} className="event-page-group__body" hidden={!open}>{children}</div>
    </section>;
}

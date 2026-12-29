"use client";

import {useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode} from "react";
import {ChevronDown, ChevronUp} from "lucide-react";
import {useT} from "@/i18n/useT";
import {useMediaQuery} from "@/utils/useMediaQuery";
import "./toolWindow.css";

const FOLDED_KEY = "event-tool-window-folded";

const noSubscribe = () => () => {};
const readFolded = () => {
    try {return window.sessionStorage.getItem(FOLDED_KEY);} catch {return null;}
};

// The organiser's own small window over a participant page: it stands in the lower right corner, is moved by its head
// and folds into a pill, so the page under it never shifts. On a phone it is a pill that opens from below. It carries
// whatever tool is running (looking at the site as someone; later the demonstration with its steps).
export function ToolWindow({title, short = title, children}: {title: string; short?: string; children: ReactNode}) {
    const t = useT()
    const phone = useMediaQuery("(max-width: 767px)", false);
    // Where there is no room beside the page it starts folded.
    const narrow = useMediaQuery("(max-width: 1023px)", false);
    const kept = useSyncExternalStore(noSubscribe, readFolded, () => null);
    const [chosen, setChosen] = useState<boolean | null>(null);
    const folded = chosen ?? (phone || (kept === null ? narrow : kept === "1"));
    const fold = (next: boolean) => {
        setChosen(next);
        // A phone always starts folded: the sheet covers the page.
        if (!phone) try {window.sessionStorage.setItem(FOLDED_KEY, next ? "1" : "0");} catch { /* Blocked storage: the choice lives until a reload. */ }
    };
    const [offset, setOffset] = useState({x: 0, y: 0});
    const box = useRef<HTMLElement>(null);
    const drag = (start: ReactPointerEvent<HTMLElement>) => {
        const element = box.current;
        if (phone || !element || start.button !== 0 || (start.target as Element).closest("button")) return;
        const rect = element.getBoundingClientRect();
        const from = {x: start.clientX - offset.x, y: start.clientY - offset.y};
        // How far it may still go each way without leaving the screen.
        const min = {x: offset.x - rect.left, y: offset.y - rect.top};
        const max = {x: offset.x + window.innerWidth - rect.right, y: offset.y + window.innerHeight - rect.bottom};
        const move = (event: PointerEvent) => setOffset({x: Math.min(max.x, Math.max(min.x, event.clientX - from.x)), y: Math.min(max.y, Math.max(min.y, event.clientY - from.y))});
        const stop = () => {window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop);};
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", stop);
    };
    const sheet = phone && !folded;
    return <aside ref={box} className={`event-tool-window${folded ? " is-folded" : ""}${sheet ? " is-sheet" : ""}`} aria-label={title}
        style={phone ? undefined : {transform: `translate(${offset.x}px, ${offset.y}px)`}}>
        {folded
            ? <button type="button" className="event-tool-window__pill" aria-expanded={false} aria-label={t("toolWindow.open", {title})} onClick={() => fold(false)}><span>{short}</span><ChevronUp size={16} aria-hidden="true" /></button>
            : <>
                <header className="event-tool-window__head" onPointerDown={drag}>
                    <b>{title}</b>
                    <button type="button" className="ib-icon-btn ib-icon-btn--sm" aria-expanded={true} aria-label={t("toolWindow.fold")} onClick={() => fold(true)}><ChevronDown size={16} aria-hidden="true" /></button>
                </header>
                <div className="event-tool-window__body">{children}</div>
            </>}
    </aside>;
}

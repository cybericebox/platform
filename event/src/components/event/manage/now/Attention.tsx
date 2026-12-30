"use client";

import {useLayoutEffect, useRef, useState, type ReactNode} from "react";
import {CircleCheck} from "lucide-react";

// The card of what needs the organiser. Its rows come from several reads, each on its own time: the card counts what
// stands in it, and says it is calm when nothing does.
export function Attention({title, calm, aside, head, foot, children}: {title: string; calm: string; /** Stands in the head instead of the count of rows. */ aside?: string; head?: ReactNode; foot?: ReactNode; children: ReactNode}) {
    const rows = useRef<HTMLDivElement>(null);
    const [count, setCount] = useState(0);
    useLayoutEffect(() => {
        const node = rows.current!;
        const read = () => setCount(node.querySelectorAll(".event-now__issue").length);
        read();
        const watch = new MutationObserver(read);
        watch.observe(node, {childList: true, subtree: true});
        return () => watch.disconnect();
    }, []);
    return <section className="event-now__card event-now__attention" aria-label={title}>
        <header><h2>{title}</h2>{aside ? <span className="event-now__aside ib-num">{aside}</span> : count > 0 && <span className="ib-tag ib-tag--warn ib-num">{count}</span>}</header>
        {head}
        <div ref={rows} className="event-now__rows">{children}</div>
        {count === 0 && <p className="event-now__calm"><CircleCheck size={28} aria-hidden="true" />{calm}</p>}
        {foot}
    </section>;
}

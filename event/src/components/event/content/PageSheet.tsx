import type {ReactNode} from "react";
import type {ContentDocument} from "@/types/eventContent";

// A page of text: one that opens with its own banner or carries the results table is laid out by its blocks.
export const isTextPage = (document: ContentDocument) => !document.blocks.some(block => block.type === "hero" || block.type === "results");

// The sheet a text page of the organiser stands on, the same for everybody who reads it and in the editor: a centred
// column with the name of the page, the white sheet and, only when there is something to press, its bottom strip.
export function PageSheet({title, children, foot, outside = false}: {title: string; children: ReactNode; foot?: ReactNode;
    // Outside the event there is no menu that names the page on a phone.
    outside?: boolean}) {
    return <div className={`event-organiser-page is-sheet${outside ? " is-outside" : ""}`}>
        <h1>{title}</h1>
        <div className="event-sheet">
            <div className="event-sheet__text">{children}</div>
            <div className="event-sheet__act">{foot}</div>
        </div>
    </div>;
}

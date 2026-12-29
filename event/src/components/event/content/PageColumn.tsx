"use client";

import {createContext, useContext, type ReactNode} from "react";
import {usePathname} from "next/navigation";
import type {ContentDocument} from "@/types/eventContent";
import {isOrganiserPage} from "../useInnerPage";
import {isTextPage, PageSheet} from "./PageSheet";

const FrameContext = createContext(false);

// What stands inside the side menu.
export function InFrame({children}: {children: ReactNode}) {
    return <FrameContext.Provider value={true}>{children}</FrameContext.Provider>;
}

// An organizers' text page stands on the same sheet inside the event and outside it (there with nothing to press, as
// the caller gives no foot). A page led by its own banner or table is as the organizers built it.
export function PageColumn({title, document, children, foot}: {title: string; document: ContentDocument; children: ReactNode; foot?: ReactNode}) {
    const framed = useContext(FrameContext);
    const path = usePathname() ?? "";
    if (!isOrganiserPage(path)) return <>{children}{foot}</>;
    if (isTextPage(document)) return <PageSheet title={title} foot={foot} outside={!framed}>{children}</PageSheet>;
    const banner = document.blocks[0]?.type === "hero";
    if (framed) return <div className="event-organiser-page">{!banner && <h1>{title}</h1>}{children}{foot}</div>;
    return <>{!banner && <h1 className="event-page-title event-page-title--phone">{title}</h1>}{children}{foot}</>;
}

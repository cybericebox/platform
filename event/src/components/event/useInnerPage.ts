"use client";

import {usePathname} from "next/navigation";
import {commonPageSlug} from "@/utils/commonPagePath";

const inner = ["/challenges", "/team", "/profile", "/scoreboard", "/forms"];
const reserved = new Set(["live", "join", "invite", "manage"]);

// An organizer's own page, public or not: the main page and the ways in (join, invite) are none.
export function isOrganiserPage(path: string): boolean {
    const slug = commonPageSlug(path);
    return !!slug && !reserved.has(slug);
}

// The working pages have the side menu, the organizers' pages among them: whoever takes part or runs the event reads
// every page inside it. A guest keeps the navbar; who of the signed-in takes part is decided by the frame.
export function useInnerPage(signedIn: boolean): boolean {
    const path = usePathname() ?? "";
    if (inner.some(href => path === href || path.startsWith(`${href}/`))) return true;
    return signedIn && isOrganiserPage(path);
}

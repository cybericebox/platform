"use client";

import {useEffect} from "react";
import {usePathname} from "next/navigation";
import {routeShown} from "@/utils/routeWait";

// Tells the wait tracker that the next page has arrived. It draws nothing: a page shows its own loader, one at a time.
// The organiser panel reads the tracker itself (ManagerShell).
export function RouteWait() {
    const pathname = usePathname();
    useEffect(() => {routeShown(pathname);}, [pathname]);
    return null;
}

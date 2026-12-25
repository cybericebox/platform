"use client";

import { useT } from "@/i18n/useT"
import {useEffect, useSyncExternalStore} from "react";
import {usePathname} from "next/navigation";
import {isRouteWaiting, routeShown, subscribeRouteWait} from "@/utils/routeWait";
import {EventLoading} from "./EventLoading";

// The sign that the next page is on the way: over the page that stays, taking no room in it. The organiser panel has
// its own (ManagerShell): there the loader stands in the middle of the content area.
export function RouteWait() {
    const t = useT()
    const pathname = usePathname();
    const waiting = useSyncExternalStore(subscribeRouteWait, isRouteWaiting, () => false);
    useEffect(() => {routeShown(pathname);}, [pathname]);
    const panel = pathname === "/manage" || !!pathname?.startsWith("/manage/");
    return waiting && !panel ? <div className="event-route-wait"><EventLoading compact label={t("common.loading")} /></div> : null;
}

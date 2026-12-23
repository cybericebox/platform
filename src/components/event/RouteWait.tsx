"use client";

import {useEffect, useSyncExternalStore} from "react";
import {usePathname} from "next/navigation";
import {isRouteWaiting, routeShown, subscribeRouteWait} from "@/utils/routeWait";
import {t} from "@/i18n/t";
import {EventLoading} from "./EventLoading";

// The sign that the next page is on the way: over the page that stays, taking no room in it.
export function RouteWait() {
    const pathname = usePathname();
    const waiting = useSyncExternalStore(subscribeRouteWait, isRouteWaiting, () => false);
    useEffect(() => {routeShown(pathname);}, [pathname]);
    return waiting ? <div className="event-route-wait"><EventLoading compact label={t("common.loading")} /></div> : null;
}

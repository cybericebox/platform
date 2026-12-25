"use client";

import {useEffect, type ReactNode} from "react";
import {useQuery} from "@tanstack/react-query";
import {getClientEventInfo} from "@/api/clientEventInfo";
import {applyEventTheme} from "@/utils/applyEventTheme";
import {AppShell} from "./AppShell";
import {EventBrandProvider} from "./EventBrandLogo";
import {OutageShell} from "./OutageShell";

// The site frame around the global error screen. The root layout failed, so nothing read on the server is left:
// the event is read here, and until it is known (or when it cannot be) the bare bar with the logo stands.
export function CrashFrame({children}: {children: ReactNode}) {
    const event = useQuery({queryKey: ["event-manager-public-info"], queryFn: getClientEventInfo, retry: false, refetchOnWindowFocus: false});
    useEffect(() => {
        if (event.data) applyEventTheme(event.data.Theme);
    }, [event.data]);
    if (!event.data) return <OutageShell>{children}</OutageShell>;
    return <EventBrandProvider logoURL={event.data.LogoURL} faviconURL={event.data.FaviconURL} name={event.data.Name}>
        <AppShell event={event.data} unavailable={false} crash>{children}</AppShell>
    </EventBrandProvider>;
}

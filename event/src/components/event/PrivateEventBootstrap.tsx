"use client";

import { useT } from "@/i18n/useT"
import {createContext, useContext, useEffect, type ReactNode} from "react";
import {useQuery} from "@tanstack/react-query";
import {getClientEventInfo} from "@/api/clientEventInfo";
import {getManageAccess} from "@/api/manage";
import type {PublicEventInfo} from "@/types/publicEventInfo";
import {demoParticipant} from "./demoParticipant";
import {useParticipantPreview} from "./ParticipantPreview";
import {GuestShell} from "./GuestShell";
import {EventErrorScreen} from "./EventErrorScreen";
import {EventLoading} from "./EventLoading";
import {EventUnavailableScreen} from "./EventUnavailableScreen";
import {openToParticipants} from "@/utils/eventOpen";
import {EventBrandProvider} from "./EventBrandLogo";
import {useEventFavicon} from "./useEventFavicon";
import {OutageShell} from "./OutageShell";
import {loadFailure} from "@/utils/loadFailure";
import {applyEventTheme} from "@/utils/applyEventTheme";

const PrivateEventContext = createContext<PublicEventInfo | null>(null);

export function usePrivateEvent(): PublicEventInfo | null {
    return useContext(PrivateEventContext);
}

// The server reads the event as a stranger, and two events have nothing for one: an event that is not open to its
// participants, which only the staff see, and an open one where nobody registers by themselves. The backend answers the
// browser for whoever is of the event, so in an open event that answer is enough: `open` draws the ordinary site.
export function PrivateEventBootstrap({children, initialEvent, open}: {children: ReactNode; initialEvent?: PublicEventInfo; open?: (event: PublicEventInfo) => ReactNode}) {
    const t = useT()
    const identity = useQuery({
        queryKey: ["event-manager-public-info"], queryFn: getClientEventInfo, enabled: !initialEvent,
        retry: false, refetchInterval: false, refetchOnWindowFocus: false,
    });
    const letIn = !!open && !!identity.data && openToParticipants(identity.data);
    const access = useQuery({
        queryKey: ["event-management-access", identity.data?.EventID],
        queryFn: () => getManageAccess(identity.data!.EventID),
        enabled: !initialEvent && !!identity.data && !letIn,
        retry: false, refetchInterval: false, refetchOnWindowFocus: false,
    });

    const verifiedEvent = initialEvent ?? (letIn || access.isSuccess ? identity.data : undefined);
    const preview = useParticipantPreview(verifiedEvent?.EventID);
    useEventFavicon(verifiedEvent?.FaviconURL);
    useEffect(() => {
        if (!verifiedEvent) return;
        applyEventTheme(verifiedEvent.Theme);
        document.title = verifiedEvent.Name;
    }, [verifiedEvent]);

    if (!initialEvent && (identity.isPending || (identity.data && !letIn && access.isPending))) {
        return <EventLoading full label={t("shell.preview.loading")} />;
    }
    if (!initialEvent && (identity.isError || !letIn && access.isError)) {
        const failure = loadFailure(identity.error ?? access.error);
        // The backend is unavailable (network failure, or a proxy 502/503/504): the guest frame stays under the
        // outage modal and the queries refetch once the API answers.
        if (failure === "unavailable") return <OutageShell />;
        // 401, 403 and 404 do not say whether the event is missing, closed or private to this
        // visitor, and a redirect would reveal that it exists: one neutral screen for all three.
        // (An unknown event address answers without CORS headers; the query turns that into a 404.)
        if (failure === "notFound") return <EventUnavailableScreen />;
        // Any other failure (the backend answered with an error) is a load failure with a retry.
        return <OutageShell><EventErrorScreen page body={t("error.load.body")} error={identity.error ?? access.error} onRetry={() => {void identity.refetch(); void access.refetch();}} /></OutageShell>;
    }
    const event = verifiedEvent!;
    return <EventBrandProvider logoURL={event.LogoURL} faviconURL={event.FaviconURL}><PrivateEventContext.Provider value={event}>
        {/* Staff see a site that is not open yet: said quietly, under the event's name or in the corner. The
            demonstration is drawn here as on an open site. */}
        {open && openToParticipants(event) ? open(event)
            : preview.active ? <GuestShell event={event} authenticated={preview.state!.status !== 0} joinStatus={preview.state!.status} participant={demoParticipant(event, preview.state!, preview.config)}>{children}</GuestShell>
            : <GuestShell event={event} authenticated staffOnly={!preview.hinted}>{children}</GuestShell>}
    </PrivateEventContext.Provider></EventBrandProvider>;
}

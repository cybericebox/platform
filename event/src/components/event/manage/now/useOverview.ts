"use client";

import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getManageOverview} from "@/api/manageOverview";
import {useSignal} from "@/utils/signals";
import {safetyPollMs} from "@/utils/participantSignals";

export const overviewKey = (eventID: string) => ["event-now-overview", eventID];

// One read for the numbers and the lists of the page; the stream of the event says when to read it again.
export function useOverview(eventID: string) {
    const client = useQueryClient();
    const again = () => void client.invalidateQueries({queryKey: overviewKey(eventID)});
    const people = useSignal(eventID, "people", true, again);
    const activity = useSignal(eventID, "activity", true, again);
    useSignal(eventID, "reports", true, again);
    useSignal(eventID, "run", true, again);
    useSignal(eventID, "showing", true, again);
    useSignal(eventID, "cases", true, again);
    useSignal(eventID, "journal", true, again);
    return useQuery({queryKey: overviewKey(eventID), queryFn: () => getManageOverview(eventID), retry: false, refetchInterval: people && activity ? safetyPollMs : 30_000, refetchOnWindowFocus: false});
}

import {useQuery} from "@tanstack/react-query";
import {getModeratorResults} from "@/api/manageResults";

export const moderatorResultsKey = (eventID: string) => ["event-now-results", eventID];

export const useFinalResults = (eventID: string, enabled: boolean) => useQuery({queryKey: moderatorResultsKey(eventID), queryFn: () => getModeratorResults(eventID), enabled, retry: false, refetchOnWindowFocus: false});

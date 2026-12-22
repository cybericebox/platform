"use client";

import {useQuery} from "@tanstack/react-query";
import {getReviewCount} from "@/api/manageAttempts";
import {reviewCountKey} from "./reviewModel";

// The number for the menu. Quiet on failure: the menu just shows no number.
export function useReviewCount(eventID: string, enabled: boolean) {
    return useQuery({queryKey: reviewCountKey(eventID), queryFn: () => getReviewCount(eventID), enabled, retry: false, refetchInterval: 30000, refetchOnWindowFocus: false});
}

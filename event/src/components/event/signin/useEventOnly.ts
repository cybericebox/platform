"use client";

import {useQuery} from "@tanstack/react-query";
import {getCurrentUser} from "@/api/clientAuth";

// Whether the signed-in person came in with an entry code. Reads what the page already asked; asks nothing itself.
export function useEventOnly(): boolean {
    return !!useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, enabled: false}).data?.EventOnly;
}

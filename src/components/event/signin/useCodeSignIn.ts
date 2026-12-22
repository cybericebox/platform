"use client";

import {useState, type MouseEvent} from "react";
import {queryOptions, useQuery, useQueryClient} from "@tanstack/react-query";
import {getSignInCodeEnabled} from "@/api/entryCode";

export const signInCodeStatus = queryOptions({
    queryKey: ["event-sign-in-code"], queryFn: getSignInCodeEnabled,
    retry: false, staleTime: 30_000, refetchOnWindowFocus: false,
});

// A «Sign in» link of a signed-out visitor. With the switch off (or unknown because the read failed) it stays the
// link it is; with the switch on it opens the sign-in window, which `href` leaves for «with an account».
export function useCodeSignIn(signedOut: boolean) {
    const [href, setHref] = useState<string | null>(null);
    const queryClient = useQueryClient();
    const status = useQuery({...signInCodeStatus, enabled: signedOut});
    function onClick(event: MouseEvent<HTMLAnchorElement>) {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || status.data === false || status.isError) return;
        event.preventDefault();
        const target = event.currentTarget.href;
        if (status.data) return setHref(target);
        void queryClient.fetchQuery(signInCodeStatus).then(
            enabled => enabled ? setHref(target) : window.location.assign(target),
            () => window.location.assign(target));
    }
    return {onClick, accountHref: href, close: () => setHref(null)};
}

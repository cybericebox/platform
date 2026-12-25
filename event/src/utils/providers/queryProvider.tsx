import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type React from "react";
import {useState} from "react";
import {ReactQueryDevtools} from "@tanstack/react-query-devtools";
import {IdentityGuard} from "@/components/event/IdentityGuard";

export function createQueryClient(): QueryClient {
    const client = new QueryClient({
        defaultOptions: {
            queries: {
                refetchOnMount: true,
                refetchOnReconnect: true,
                // No query polls or refetches on focus by default: /auth/me, navigation and access queries do not change
                // during a session. A query whose data changes sets its own refetchInterval / refetchOnWindowFocus.
                // The banner bar and the inbox follow the shared pulse (utils/pulse.ts).
                refetchOnWindowFocus: false,
                staleTime: 60 * 1000,
                refetchInterval: false,
                // The browser fetch wrapper (trackApiFetch) already repeats a read the server shed;
                // a second retry layer here would multiply the requests on a busy server.
                retry: false,
            },
        }
    });
    // The session and the management access are read by a screen and by the header standing over its error at once. A
    // header mounting must not ask a failed one again: the screen would fall back to its loader, take the header away,
    // fail, and mount it again without end. Each screen has its own retry.
    for (const queryKey of [["event-current-user"], ["event-management-access"]]) client.setQueryDefaults(queryKey, {retryOnMount: false});
    return client;
}

export default function QueryProvider({children}: {
    children: React.ReactNode;
}) {
    const [queryClient] = useState(createQueryClient)
    return (
        <QueryClientProvider client={queryClient}>
            <IdentityGuard />
            {children}
            <ReactQueryDevtools initialIsOpen={false}/>
        </QueryClientProvider>
    )
}

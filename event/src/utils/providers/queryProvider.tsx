import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type React from "react";
import {useState} from "react";
import {ReactQueryDevtools} from "@tanstack/react-query-devtools";
import {IdentityGuard} from "@/components/event/IdentityGuard";

// A block that shows an error keeps it until the person asks again or the read succeeds: a read the site repeats by
// itself (a clock, a signal, a probe that answered) goes on behind it. Without this the repeat of a failed read, which
// has nothing to show, would bring the loader back and then the error, round and round.
function keepErrorsWhileAskedQuietly(client: QueryClient) {
    // True only while the person's own click is being handled: what starts to read then is what they asked for.
    let clicked = false;
    if (typeof window !== "undefined") window.addEventListener("click", () => {
        clicked = true;
        setTimeout(() => { clicked = false; }, 0);
    }, true);
    const failed = new WeakMap<object, Error>();
    client.getQueryCache().subscribe(event => {
        if (event.type !== "updated") return;
        const {query, action} = event;
        if (action.type === "error") failed.set(query, action.error as Error);
        else if (action.type === "success") failed.delete(query);
        else if (action.type === "fetch" && query.state.data === undefined) {
            const error = failed.get(query);
            if (clicked) failed.delete(query);
            else if (error) query.setState({status: "error", error});
        }
    });
}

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
                // A failed read is often read at once by a frame and by what stands inside it. Something mounting must
                // not ask it again: the frame would fall back to its loader, take that part away, fail, and mount it
                // again without end. Every error state has its own «try again».
                retryOnMount: false,
            },
        }
    });
    keepErrorsWhileAskedQuietly(client);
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

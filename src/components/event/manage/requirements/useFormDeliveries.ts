"use client";

import {useEffect} from "react";
import {keepPreviousData, useInfiniteQuery} from "@tanstack/react-query";
import {getFormDeliveriesPage, type FormDelivery} from "@/api/manageRequirements";

export const deliveriesKey = (eventID: string, formID: string) => ["event-management-form-deliveries", eventID, formID];

// All the deliveries of a form. The server sends them in pages; the first page shows at once and the rest loads in the
// background, one page after another. What is derived from the rows (the counts of a state, who has not answered) is
// certain only when `complete`: until then the rows are a part, and a count or an empty result of a filter would be a guess.
export function useFormDeliveries(eventID: string, formID: string, options: {refetchInterval?: number} = {}) {
    const query = useInfiniteQuery({
        queryKey: deliveriesKey(eventID, formID),
        queryFn: ({pageParam}) => getFormDeliveriesPage(eventID, formID, pageParam),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: last => last.next ?? undefined,
        refetchOnWindowFocus: false, refetchInterval: options.refetchInterval, placeholderData: keepPreviousData,
    });
    const {hasNextPage, isFetching, isFetchNextPageError, fetchNextPage} = query;
    // A page that arrives changes the count of pages even when the fetching flag was never seen on: that wakes the next read.
    const pages = query.data?.pages.length ?? 0;
    useEffect(() => {
        if (hasNextPage && !isFetching && !isFetchNextPageError) void fetchNextPage();
    }, [hasNextPage, isFetching, isFetchNextPageError, fetchNextPage, pages]);
    const rows: FormDelivery[] | undefined = query.data?.pages.flatMap(page => page.rows);
    return {
        query, rows,
        complete: !!query.data && !hasNextPage,
        // The rest of the pages is on its way (or stopped on an error: restFailed).
        loadingRest: !!query.data && !!hasNextPage && !isFetchNextPageError,
        restFailed: !!query.data && !!hasNextPage && isFetchNextPageError,
        retryRest: () => void fetchNextPage(),
    };
}

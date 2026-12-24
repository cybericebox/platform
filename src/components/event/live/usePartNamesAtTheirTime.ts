"use client";

import {useQueryClient, type QueryKey} from "@tanstack/react-query";
import type {LiveScreenByLink} from "@/api/manageLive";
import {useAtItsMoment} from "@/utils/useAtItsMoment";

// A screen read before a part opened has its number only: the name is asked for when it is due, so it appears by itself.
export function usePartNamesAtTheirTime({queryKey, screen, readAt, read, lostOn, onLost}: {
    queryKey: QueryKey;
    screen: LiveScreenByLink | undefined;
    // When that screen was read (react-query's dataUpdatedAt).
    readAt: number;
    read: (at: string, signal: AbortSignal) => Promise<LiveScreenByLink>;
    // Whether a failed read says that the reader may not read it any more.
    lostOn: (error: unknown) => boolean;
    onLost: () => void;
}) {
    const queryClient = useQueryClient();
    useAtItsMoment({
        moment: screen?.NextChangeAt ?? null,
        source: String(readAt),
        clockOffset: () => {
            const offset = Date.parse(screen?.ServerNow ?? "") - readAt;
            return Number.isFinite(offset) ? offset : 0;
        },
        onLost,
        ask: async (at, signal) => {
            try {
                const next = await read(at, signal);
                return {serverNow: Date.parse(next.ServerNow ?? ""), next: next.NextChangeAt ?? null, apply: () => { queryClient.setQueryData(queryKey, next); }};
            } catch (error) {
                if (lostOn(error)) return "lost";
                throw error;
            }
        },
    });
}

"use client";

import {useEffect} from "react";
import {useQueryClient, type Query} from "@tanstack/react-query";
import {useRouter} from "next/navigation";
import {ParticipationStatusEnum} from "@/types/event";
import {forgetRememberedState} from "@/utils/rememberedState";
import {clearPageCache} from "@/host/lib/pageCache";
import {forgetScrollPlaces} from "./useScrollMemory";

// Pages show what the cache holds at once, so the cache must never outlive the person it was read for. This forgets it
// when the account changes or ends (here, in another tab, or by expiry) and when the participation is taken away.
// (Manual-scoring drafts are keyed by account and survive a new sign-in; «Sign out» clears them itself.)
const USER = "event-current-user";
const JOIN = "event-join-status";
const isIdentity = (query: Query) => query.queryKey[0] === USER || query.queryKey[0] === JOIN;
// A tab that returns to the front asks who is signed in, at most this often.
const RECHECK_MS = 10_000;

export function IdentityGuard() {
    const queryClient = useQueryClient();
    const router = useRouter();

    useEffect(() => {
        let user: string | null | undefined;
        const approved = new Set<string>();
        const refused = new Set<string>();
        function forget() {
            forgetRememberedState();
            clearPageCache();
            forgetScrollPlaces();
            const rest = {predicate: (query: Query) => !isIdentity(query)};
            queryClient.removeQueries({...rest, type: "inactive"});
            // what is on screen drops its data and reads it again as whoever is here now
            void queryClient.resetQueries(rest);
            router.refresh();
        }
        return queryClient.getQueryCache().subscribe(event => {
            if (event.type !== "updated") return;
            const {query, action} = event;
            if (action.type === "error") {
                // a refusal means the session or the rights moved: ask who is here again
                const status = (action.error as {status?: number} | null)?.status;
                if (isIdentity(query) || status !== 401 && status !== 403 || refused.has(query.queryHash)) return;
                refused.add(query.queryHash);
                void queryClient.invalidateQueries({predicate: isIdentity});
                return;
            }
            if (action.type !== "success") return;
            refused.delete(query.queryHash);
            if (query.queryKey[0] === USER) {
                const next = (query.state.data as {ID?: string} | null)?.ID ?? null;
                const before = user;
                user = next;
                if (before !== undefined && before !== next) {
                    approved.clear();
                    forget();
                }
            } else if (query.queryKey[0] === JOIN) {
                const isApproved = query.state.data === ParticipationStatusEnum.ApprovedParticipationStatus;
                if (isApproved) approved.add(query.queryHash);
                else if (approved.delete(query.queryHash)) forget();
            }
        });
    }, [queryClient, router]);

    useEffect(() => {
        let asked = Date.now();
        const recheck = () => {
            if (document.visibilityState === "hidden" || Date.now() - asked < RECHECK_MS) return;
            asked = Date.now();
            void queryClient.invalidateQueries({queryKey: [USER]});
        };
        window.addEventListener("focus", recheck);
        document.addEventListener("visibilitychange", recheck);
        return () => {
            window.removeEventListener("focus", recheck);
            document.removeEventListener("visibilitychange", recheck);
        };
    }, [queryClient]);

    return null;
}

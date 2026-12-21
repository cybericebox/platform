"use client";

import {useState} from "react";
import {usePathname, useRouter} from "next/navigation";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getOwnBoard} from "@/api/participantChallenges";
import {confirmPage} from "@/api/pageConfirm";
import {EventButton} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";
import {t} from "@/i18n/t";
import {reservedPageSlugs} from "./content/pageSlugs";

export const blockingKey = (eventID: string) => ["event-page-blocking", eventID];

// The button at the end of a page the organizer marked «blocks until done»: while the page waits for this person it
// confirms it, and afterwards the way goes back to the tasks. Nobody confirms for another person.
export function BlockingPageConfirm({eventID}: {eventID: string}) {
    const path = usePathname() ?? "";
    const router = useRouter();
    const queryClient = useQueryClient();
    const [busy, setBusy] = useState(false);
    const slug = /^\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path) ? path.slice(1) : "";
    const board = useQuery({
        queryKey: blockingKey(eventID), queryFn: async () => (await getOwnBoard(eventID)).Blocking,
        enabled: !!slug && !reservedPageSlugs.has(slug), retry: false, refetchOnWindowFocus: false,
    });
    if (!slug || !board.data?.some(item => item.Kind === "page" && item.Slug === slug)) return null;
    async function confirm() {
        if (busy) return;
        setBusy(true);
        try {
            await confirmPage(eventID, slug);
            await Promise.all([queryClient.invalidateQueries({queryKey: blockingKey(eventID)}), queryClient.invalidateQueries({queryKey: ["event-own-challenges", eventID]})]);
            router.push("/challenges");
        } catch (failure) { toastFailure(failure, t("challenges.confirmFailed")); }
        finally { setBusy(false); }
    }
    return <div className="event-confirm"><EventButton className="ib-btn ib-btn--primary" busy={busy} busyLabel={t("common.busy.saving")} onClick={() => void confirm()}>{t("challenges.confirm")}</EventButton></div>;
}

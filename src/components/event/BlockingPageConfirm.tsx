"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import {useRouter} from "next/navigation";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {z} from "zod";
import {useParticipantContext} from "./ParticipantShell";
import {useParticipantPreview} from "./ParticipantPreview";
import {requireApiOrigin} from "@/utils/origins";
import {confirmPage} from "@/api/pageConfirm";
import {EventButton} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";

// The button at the end of a page the organizer marked «blocks until done»: the page itself says it waits for this
// person (AwaitsConfirmation), the button confirms it, and afterwards the way goes back to the tasks.
// Nobody confirms for another person.
export function BlockingPageConfirm({eventID, slug}: {eventID: string; slug: string}) {
    const t = useT()
    const router = useRouter();
    const queryClient = useQueryClient();
    const [busy, setBusy] = useState(false);
    async function confirm() {
        if (busy) return;
        setBusy(true);
        try {
            await confirmPage(eventID, slug);
            queryClient.setQueryData(["event-page-awaits", eventID, slug], false);
            await queryClient.invalidateQueries({queryKey: ["event-own-challenges", eventID]});
            router.push("/challenges");
        } catch (failure) { toastFailure(failure, t("challenges.confirmFailed")); }
        finally { setBusy(false); }
    }
    return <div className="event-confirm"><EventButton className="ib-btn ib-btn--primary" busy={busy} busyLabel={t("common.busy.saving")} onClick={() => void confirm()}>{t("challenges.confirm")}</EventButton></div>;
}

// A public page is drawn by the shared server render, which holds nothing personal. A signed-in participant (not a guest,
// not a preview) asks the page itself, privately, whether it waits for this person; only then the button appears, at the
// bottom of the page, so nothing above it moves. A guest sends no request.
export function PageConfirmGate({eventID, slug}: {eventID: string; slug: string}) {
    const participant = useParticipantContext();
    const preview = useParticipantPreview(eventID);
    const awaits = useQuery({
        queryKey: ["event-page-awaits", eventID, slug],
        queryFn: async () => {
            const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/content/pages/${encodeURIComponent(slug)}`, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
            if (!response.ok) return false;
            return z.object({Data: z.object({AwaitsConfirmation: z.boolean().optional()})}).parse(await response.json()).Data.AwaitsConfirmation === true;
        },
        enabled: !!participant && !preview.active, retry: false, refetchOnWindowFocus: false,
    });
    return awaits.data ? <BlockingPageConfirm eventID={eventID} slug={slug} /> : null;
}

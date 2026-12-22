"use client";

import {useState} from "react";
import {useRouter} from "next/navigation";
import {useQueryClient} from "@tanstack/react-query";
import {confirmPage} from "@/api/pageConfirm";
import {EventButton} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";
import {t} from "@/i18n/t";

// The button at the end of a page the organizer marked «blocks until done»: the page itself says it waits for this
// person (AwaitsConfirmation), the button confirms it, and afterwards the way goes back to the tasks.
// Nobody confirms for another person.
export function BlockingPageConfirm({eventID, slug}: {eventID: string; slug: string}) {
    const router = useRouter();
    const queryClient = useQueryClient();
    const [busy, setBusy] = useState(false);
    async function confirm() {
        if (busy) return;
        setBusy(true);
        try {
            await confirmPage(eventID, slug);
            await queryClient.invalidateQueries({queryKey: ["event-own-challenges", eventID]});
            router.push("/challenges");
        } catch (failure) { toastFailure(failure, t("challenges.confirmFailed")); }
        finally { setBusy(false); }
    }
    return <div className="event-confirm"><EventButton className="ib-btn ib-btn--primary" busy={busy} busyLabel={t("common.busy.saving")} onClick={() => void confirm()}>{t("challenges.confirm")}</EventButton></div>;
}

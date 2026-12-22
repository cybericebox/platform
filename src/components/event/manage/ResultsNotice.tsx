"use client";

import {useState} from "react";
import Link from "next/link";
import {Megaphone} from "lucide-react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {apiErrorText} from "@/api/apiErrors";
import {getResultsSettings, sendResultsNotice} from "@/api/manageResults";
import {journalTime} from "@/components/event/manage/journalShared";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {t} from "@/i18n/t";

// «Повідомити про підсумки»: after the finish the organizer tells the participants once. While it cannot be sent, the
// reason stands in place of the button. `blocked` is what the page already knows: hidden or still frozen results.
export function ResultsNotice({eventID, blocked}: {eventID: string; blocked: "hidden" | "frozen" | null}) {
    const queryClient = useQueryClient();
    const queryKey = ["event-management-results-notice", eventID];
    const settings = useQuery({queryKey, queryFn: () => getResultsSettings(eventID), retry: false, refetchOnWindowFocus: false}).data;
    const [state, setState] = useState<"closed" | "asked" | "busy">("closed");
    const [error, setError] = useState("");
    // Unknown until read; a server without the notice sends no count.
    if (!settings || (settings.NoticeRecipients === null && !settings.NoticeSentAt)) return null;

    async function send() {
        setState("busy"); setError("");
        try {
            queryClient.setQueryData(queryKey, await sendResultsNotice(eventID));
            setState("closed");
            toast.success(t("manage.results.notice.sentToast"));
        } catch (failure) {
            setError(apiErrorText(failure, t("manage.results.notice.failed")));
            setState("asked");
            void queryClient.invalidateQueries({queryKey});
        }
    }

    const reason = settings.NoticeSentAt ? t("manage.results.notice.sent", {date: journalTime.format(new Date(settings.NoticeSentAt))})
        : blocked === "hidden" ? t("manage.results.notice.hidden")
        : blocked === "frozen" ? t("manage.results.notice.frozen")
        : settings.NoticeRecipients === 0 ? t("manage.results.notice.nobody") : null;
    return <div className="event-manage-notice event-results-freeze" role="status" aria-label={t("manage.results.notice.label")}>
        <Megaphone size={18} aria-hidden="true" />
        <span className="event-results-freeze__text">{reason ?? t("manage.results.notice.ready")}
            {!settings.NoticeSentAt && blocked === "hidden" && <> <Link href="/manage/results-settings">{t("manage.results.notice.settings")}</Link></>}</span>
        {reason === null && <button className="ib-btn ib-btn--sm ib-btn--primary" type="button" onClick={() => { setError(""); setState("asked"); }}>{t("manage.results.notice.send")}</button>}
        <ConfirmDialog open={state !== "closed"} onCancel={() => setState("closed")} title={t("manage.results.notice.confirmTitle")}
            description={t("manage.results.notice.confirmBody", {count: settings.NoticeRecipients ?? 0})} confirmLabel={t("manage.results.notice.confirm")}
            busyLabel={t("common.busy.sending")} busy={state === "busy"} error={error || undefined} onConfirm={() => void send()} />
    </div>;
}

"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import Link from "next/link";
import {Megaphone} from "lucide-react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {apiErrorText} from "@/api/apiErrors";
import {getResultsSettings, sendResultsNotice} from "@/api/manageResults";
import {journalTime} from "@/components/event/manage/journalShared";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";

// «Повідомити про підсумки»: after the finish the organizer tells the participants once. While it cannot be sent, the
// reason stands in place of the button. `hidden`: the participants do not see the results.
// `row`: in a list of rows (the «Now» page), else a band of its own.
export function ResultsNotice({eventID, hidden, row = false}: {eventID: string; hidden: boolean; row?: boolean}) {
    const t = useT()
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

    const reason = settings.NoticeSentAt ? t("manage.results.notice.sent", {date: journalTime().format(new Date(settings.NoticeSentAt))})
        : hidden ? t("manage.results.notice.hidden")
        : settings.NoticeRecipients === 0 ? t("manage.results.notice.nobody") : null;
    // As a row of «what is left»: once sent, nothing is.
    if (row && settings.NoticeSentAt) return null;
    const sendButton = reason === null && <button className={`ib-btn ib-btn--sm${row ? " event-now__action" : " ib-btn--primary"}`} type="button" onClick={() => { setError(""); setState("asked"); }}>{t(row ? "manage.results.notice.confirm" : "manage.results.notice.send")}</button>;
    const toSettings = !settings.NoticeSentAt && hidden && <> <Link href="/manage/results/visibility">{t("manage.results.notice.settings")}</Link></>;
    return <div className={row ? "event-now__issue" : "event-manage-notice event-results-freeze"} role="status" aria-label={t("manage.results.notice.label")}>
        {row
            ? <><span className="event-now__sign is-quiet" aria-hidden="true"><Megaphone className="ib-icon" /></span><span className="event-now__what"><b>{t("manage.results.notice.send")}</b><small>{reason ?? t("manage.results.notice.ready")}{toSettings}</small></span></>
            : <><Megaphone size={18} aria-hidden="true" /><span className="event-results-freeze__text">{reason ?? t("manage.results.notice.ready")}{toSettings}</span></>}
        {sendButton}
        <ConfirmDialog open={state !== "closed"} onCancel={() => setState("closed")} title={t("manage.results.notice.confirmTitle")}
            description={t("manage.results.notice.confirmBody", {count: settings.NoticeRecipients ?? 0})} confirmLabel={t("manage.results.notice.confirm")}
            busyLabel={t("common.busy.sending")} busy={state === "busy"} error={error || undefined} onConfirm={() => void send()} />
    </div>;
}

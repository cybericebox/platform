"use client";

import { useT } from "@/i18n/useT"
import {useState, type FormEvent} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {ManageApiError} from "@/api/manage";
import {MAX_REPORT_BODY, reportError, sendReport, TEAM_STANDING_CODES} from "@/api/participantFairplay";
import {DialogModal} from "@/components/event/DialogModal";
import {EventButton} from "@/components/ui/EventButton";
import {useParticipantPreview} from "@/components/event/ParticipantPreview";

export const reportsKey = (eventID: string) => ["event-fairplay-own-reports", eventID];

// A problem (about a task or the event, goes to the organisers) or an appeal (against the latest decision about the team, goes to the jury).
// One text; the answer comes back once, in the list of the reports.
export function ReportDialog({eventID, kind, challengeID, challengeName, onClose}: {eventID: string; kind: "problem" | "appeal"; challengeID?: string; challengeName?: string; onClose: () => void}) {
    const t = useT()
    const queryClient = useQueryClient();
    const demo = useParticipantPreview(eventID);
    const [body, setBody] = useState("");
    const [fieldError, setFieldError] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (busy) return;
        if (!body.trim()) { setFieldError(t("fairplay.report.required")); return; }
        if (demo.active) {
            demo.update({reports: [...demo.state?.reports ?? [], {Kind: kind, Body: body.trim(), CreatedAt: new Date().toISOString()}]});
            toast.success(t("fairplay.report.sent"));
            onClose();
            return;
        }
        setFieldError(""); setError(""); setBusy(true);
        try {
            await sendReport(eventID, {Kind: kind, ...(challengeID ? {ChallengeID: challengeID} : {}), Body: body.trim()});
            await queryClient.invalidateQueries({queryKey: reportsKey(eventID)});
            toast.success(t("fairplay.report.sent"));
            onClose();
        } catch (failure) {
            const code = failure instanceof ManageApiError ? failure.code : undefined;
            if (code === reportError.invalid) setFieldError(t("fairplay.report.invalid"));
            else if (code === reportError.limit) setError(t("fairplay.report.limit"));
            else if (code === reportError.noDecision) setError(t("fairplay.report.noDecision"));
            else if (code !== undefined && TEAM_STANDING_CODES.includes(code)) setError(t("fairplay.report.standing"));
            else setError(t("fairplay.report.failed"));
        } finally { setBusy(false); }
    }

    return <DialogModal open onClose={onClose} size="md" title={t(kind === "appeal" ? "fairplay.report.appealTitle" : "fairplay.report.problemTitle")} description={challengeName || undefined}
        footer={<EventButton type="submit" form="fp-report-form" className="ib-btn ib-btn--primary" busy={busy} busyLabel={t("common.busy.sending")}>{t("fairplay.report.send")}</EventButton>}>
        <form method="post" id="fp-report-form" className="event-fairplay-report" onSubmit={event => void submit(event)} noValidate>
            {error && <p className="ib-form__error" role="alert">{error}</p>}
            <div className={`ib-field${fieldError ? " is-invalid" : ""}`}>
                <label className="ib-field__label" htmlFor="fp-report-body">{t(kind === "appeal" ? "fairplay.report.appealLabel" : "fairplay.report.problemLabel")}</label>
                <textarea id="fp-report-body" className="ib-input" rows={5} maxLength={MAX_REPORT_BODY} value={body} aria-invalid={!!fieldError} aria-describedby={fieldError ? "fp-report-error" : undefined}
                    onChange={event => {setBody(event.target.value); setFieldError("");}} />
                {fieldError && <p className="ib-field__error" id="fp-report-error" role="alert">{fieldError}</p>}
            </div>
        </form>
    </DialogModal>;
}

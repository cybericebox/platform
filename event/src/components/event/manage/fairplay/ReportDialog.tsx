"use client";

import { useT } from "@/i18n/useT"
import {useState, type FormEvent} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {ManageApiError} from "@/api/manage";
import {answerReport, fairplayError, MAX_FAIRPLAY_ANSWER, openCaseFromReport, type Report} from "@/api/manageFairplay";
import {Details} from "@ui/page/Details";
import {EventButton} from "@/components/ui/EventButton";
import {useManager} from "@/components/event/manage/ManagerShell";
import {toastFailure} from "@/components/ui/toastApiError";
import {t} from "@/i18n/t";
import {when} from "./fairplayModel";

export const machinesLine = (report: Report): string => {
    const machines = report.Context.machines;
    if (!machines) return "";
    // The server sends the state of the machines in words (Running, Stopped, Deleted, or none for a team without them) and whether they are ready.
    const state = machines.actual === "none" ? "none" : machines.actual === "Running" ? (machines.ready ? "running" : "starting") : machines.actual === "Stopped" ? "stopped" : machines.actual === "Deleted" ? "deleted" : "";
    if (!state) return "";
    const parts = [t("manage.fairplay.machines", {state: t(`manage.fairplay.machines.${state}`)})];
    // The failure is a code: shown in words from the lab catalog, an unknown code is not shown.
    const failure = machines.failure ? t(`lab.live.failure.${machines.failure}`) : "";
    if (failure && failure !== `lab.live.failure.${machines.failure}`) parts.push(failure);
    return parts.join(" · ");
};

// A report of a team: the words of the team, what the platform knows (the task, the state of the machines), one answer.
// A problem is answered by an organizer, an appeal by the jury; «Відкрити випадок» makes a case of it.
export function ReportDetails({report, taskNames, canDecide, canProblem, onCase, onClose}: {report: Report; taskNames: Record<string, string>; canDecide: boolean; canProblem: boolean; onCase: (caseID: string) => void; onClose: () => void}) {
    const t = useT()
    const {event} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const [answer, setAnswer] = useState("");
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState<"" | "answer" | "case">("");
    const open = report.Status === "open";
    const mayAnswer = open && (report.Kind === "appeal" ? canDecide : canProblem);
    const mayOpenCase = canDecide || canProblem;
    const line = machinesLine(report);

    async function send(formEvent: FormEvent) {
        formEvent.preventDefault();
        if (busy) return;
        if (!answer.trim()) { setError(t("manage.fairplay.answerRequired")); return; }
        setError(""); setNotice(""); setBusy("answer");
        try {
            await answerReport(eventID, report.ID, answer.trim());
            await queryClient.invalidateQueries({queryKey: ["event-fairplay-reports", eventID]});
            toast.success(t("manage.fairplay.answered"));
            onClose();
        } catch (failure) {
            const code = failure instanceof ManageApiError ? failure.code : undefined;
            if (code === fairplayError.sameDecider) setNotice(t("manage.fairplay.sameDecider"));
            else if (code === fairplayError.answeredAlready) { setNotice(t("manage.fairplay.answeredAlready")); void queryClient.invalidateQueries({queryKey: ["event-fairplay-reports", eventID]}); }
            else setNotice(t("manage.fairplay.answerFailed"));
        } finally { setBusy(""); }
    }
    async function openCase() {
        if (busy) return;
        setBusy("case"); setNotice("");
        try {
            const opened = await openCaseFromReport(eventID, report.ID);
            await Promise.all([queryClient.invalidateQueries({queryKey: ["event-fairplay-cases", eventID]}), queryClient.invalidateQueries({queryKey: ["event-fairplay-reports", eventID]})]);
            onCase(opened.ID);
        } catch (failure) { toastFailure(failure, t("manage.fairplay.caseOpenFailed")); }
        finally { setBusy(""); }
    }

    const footer = mayAnswer || mayOpenCase ? <>
        {mayOpenCase && (report.OpenedCaseID
            ? <button type="button" className="ib-btn event-fairplay__foot-left" onClick={() => onCase(report.OpenedCaseID!)}>{t("manage.fairplay.goToCase")}</button>
            : <EventButton type="button" className="ib-btn event-fairplay__foot-left" busy={busy === "case"} busyLabel={t("manage.fairplay.opening")} onClick={() => void openCase()}>{t("manage.fairplay.openCase")}</EventButton>)}
        {mayAnswer && <EventButton type="submit" form="fp-answer-form" className="ib-btn ib-btn--primary" busy={busy === "answer"} busyLabel={t("common.busy.sending")}>{t("manage.fairplay.sendAnswer")}</EventButton>}
    </> : undefined;
    return <Details onClose={onClose} title={t(report.Kind === "appeal" ? "manage.fairplay.kind.appeal" : "manage.fairplay.kind.problem")}
        meta={[report.TeamName, report.ChallengeID ? taskNames[report.ChallengeID] : "", when(report.CreatedAt)].filter(Boolean).join(" · ")}
        actions={footer}>
        <div className="event-fairplay">
            {notice && <p className="ib-form__error" role="alert">{notice}</p>}
            <p className="event-fairplay__body">{report.Body || t("fairplay.textErased")}</p>
            {line && <p className="event-fairplay__meta">{line}</p>}
            {report.Status === "answered" && <section aria-labelledby="fp-answer"><h3 id="fp-answer">{t("manage.fairplay.answer")}</h3><p className="event-fairplay__body">{report.Answer || t("fairplay.textErased")}</p><p className="event-fairplay__meta">{when(report.AnsweredAt)}</p></section>}
            {mayAnswer && <form method="post" id="fp-answer-form" className="event-fairplay__form" onSubmit={event => void send(event)} noValidate>
                <div className={`ib-field${error ? " is-invalid" : ""}`}>
                    <label className="ib-field__label" htmlFor="fp-answer-text">{t("manage.fairplay.answer")}</label>
                    <textarea id="fp-answer-text" className="ib-input" rows={4} maxLength={MAX_FAIRPLAY_ANSWER} value={answer} aria-invalid={!!error} aria-describedby={error ? "fp-answer-who fp-answer-error" : "fp-answer-who"} onChange={event => {setAnswer(event.target.value); setError("");}} />
                    <p className="ib-field__hint" id="fp-answer-who">{t("manage.fairplay.answerWho", {team: report.TeamName})}</p>
                    {error && <p className="ib-field__error" id="fp-answer-error" role="alert">{error}</p>}
                </div>
            </form>}
        </div>
    </Details>;
}

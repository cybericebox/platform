"use client";

import { useT } from "@/i18n/useT"
import {useState, type FormEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {ManageApiError} from "@/api/manage";
import {decideCase, fairplayError, getCase, getCaseReports, MAX_FAIRPLAY_REASON, OUTCOMES, reviseCase, type DecisionInput, type Outcome} from "@/api/manageFairplay";
import {getManageTeamProfile} from "@/api/manageTeams";
import {Details} from "@ui/page/Details";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EventButton} from "@/components/ui/EventButton";
import {EventSelect} from "@/components/ui/EventSelect";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EmptyState} from "@/components/ui/EmptyState";
import {useManager} from "@/components/event/manage/ManagerShell";
import {caseMoments, caseNote, momentText, outcomeAction, outcomeHint, outcomeLabel, ruleLabel, subjectOf, when, wordsOf} from "./fairplayModel";

type Fields = {outcome?: string; reason?: string; target?: string};
const code = (error: unknown) => error instanceof ManageApiError ? error.code : undefined;

// A case: what happened, the facts in time order, the decisions so far, and one decision with a reason.
export function CaseDetails({caseID, taskNames, canDecide, onClose}: {caseID: string; taskNames: Record<string, string>; canDecide: boolean; onClose: () => void}) {
    const t = useT()
    const {event} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const query = useQuery({queryKey: ["event-fairplay-case", eventID, caseID], queryFn: () => getCase(eventID, caseID), retry: false, refetchOnWindowFocus: false});
    const [revising, setRevising] = useState(false);
    const [outcome, setOutcome] = useState<Outcome | null>(null);
    const [reason, setReason] = useState("");
    const [taskID, setTaskID] = useState("");
    const [userID, setUserID] = useState("");
    const [errors, setErrors] = useState<Fields>({});
    const [notice, setNotice] = useState("");
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);
    const data = query.data;
    const subject = data ? subjectOf(data) : undefined;
    const teamName = (id: string | null) => data?.Teams.find(team => team.ID === id)?.Name ?? t("manage.fairplay.team");
    const task = (id: string | null) => (id && taskNames[id]) || t("manage.fairplay.task");
    const members = useQuery({queryKey: ["event-fairplay-members", eventID, subject?.ID], queryFn: async () => (await getManageTeamProfile(eventID, subject!.ID)).Team.Members, enabled: !!subject && outcome === 5 && (revising || data?.Status === "open"), retry: false, refetchOnWindowFocus: false});
    // A case opened from a report starts with its words.
    const reports = useQuery({queryKey: ["event-fairplay-reports", eventID, "of-case", caseID], queryFn: () => getCaseReports(eventID, caseID), enabled: data?.Rule === "report", retry: false, refetchOnWindowFocus: false});
    const factTasks = [...new Set((data?.Facts ?? []).map(fact => fact.ChallengeID).filter((value): value is string => !!value))];
    const deciding = canDecide && !!data && (data.Status === "open" || revising);

    // The task an annulment is about: the one task of the facts, or the one picked among several.
    const annulTask = factTasks.length === 1 ? factTasks[0] : taskID;
    function input(): DecisionInput {
        if (outcome === null) throw new Error("no outcome");
        return {Outcome: outcome, Reason: reason.trim(), ...(outcome >= 2 && subject ? {TeamID: subject.ID} : {}), ...(outcome === 2 ? {ChallengeID: annulTask} : {}), ...(outcome === 5 ? {UserID: userID} : {})};
    }
    function validate(): boolean {
        const next: Fields = {};
        if (outcome === null) return false;
        if (outcome !== 0 && !reason.trim()) next.reason = t("manage.fairplay.reasonRequired");
        if (outcome === 2 && !annulTask) next.target = t("manage.fairplay.pickTask");
        if (outcome === 5 && !userID) next.target = t("manage.fairplay.pickPerson");
        setErrors(next);
        return Object.keys(next).length === 0;
    }
    function submit(formEvent: FormEvent) {
        formEvent.preventDefault();
        if (busy || !validate()) return;
        // The heavy outcomes (the answer, the team, the person) are asked about once more.
        if (outcome !== null && outcome >= 2) setAsking(true); else void send();
    }
    async function send() {
        setBusy(true); setNotice("");
        try {
            await (revising ? reviseCase : decideCase)(eventID, caseID, input());
            await Promise.all([queryClient.invalidateQueries({queryKey: ["event-fairplay-case", eventID, caseID]}), queryClient.invalidateQueries({queryKey: ["event-fairplay-cases", eventID]}), queryClient.invalidateQueries({queryKey: ["event-fairplay-reports", eventID]})]);
            setAsking(false); setRevising(false); setOutcome(null); setReason(""); setErrors({});
            toast.success(t("manage.fairplay.decided"));
        } catch (failure) {
            setAsking(false);
            const c = code(failure);
            if (c === fairplayError.reason) setErrors({reason: t("manage.fairplay.reasonInvalid")});
            else if (c === fairplayError.invalidTarget) setErrors({target: t("manage.fairplay.targetInvalid")});
            else if (c === fairplayError.outcomeUnavailable) setErrors({outcome: t("manage.fairplay.outcomeUnavailable")});
            else if (c === fairplayError.alreadyDecided) { setNotice(t("manage.fairplay.alreadyDecided")); void query.refetch(); }
            else setNotice(t("manage.fairplay.decideFailed"));
        } finally { setBusy(false); }
    }

    // The foot holds the one main button (the form is above it); nothing is chosen in advance, so it waits for a choice.
    const footer = deciding ? <>
        {revising && <button type="button" className="ib-btn event-fairplay__foot-left" disabled={busy} onClick={() => {setRevising(false); setOutcome(null); setErrors({});}}>{t("common.cancel")}</button>}
        <EventButton type="submit" form="fp-decision-form" className="ib-btn ib-btn--primary" disabled={outcome === null} busy={busy && !asking} busyLabel={t("common.busy.saving")}>{t("manage.fairplay.save")}</EventButton>
    </> : undefined;
    const note = data ? caseNote(wordsOf(data)) : "";
    const about = data ? [...factTasks.map(task), note].filter(Boolean).join(" · ") : "";
    return <Details onClose={onClose} title={data ? subject?.Name ?? ruleLabel(data.Rule) : t("manage.fairplay.case")} actions={footer}>
        {query.isError && !data ? <EventLoadError message={t("manage.fairplay.caseFailed")} error={query.error} onRetry={() => void query.refetch()} />
            : !data ? <EventLoading event={event} />
            : <div className="event-fairplay">
                {notice && <p className="ib-form__error" role="alert">{notice}</p>}
                <div className="event-fairplay__cause"><b>{ruleLabel(data.Rule)}</b>{about && <span className="event-fairplay__meta">{about}</span>}</div>
                {data.Rule === "report" && <section aria-labelledby="fp-report"><h3 id="fp-report">{t("manage.fairplay.caseReport")}</h3>
                    {reports.isPending ? <EventLoading event={event} /> : reports.isError ? <EventLoadError message={t("manage.fairplay.caseReportFailed")} error={reports.error} onRetry={() => void reports.refetch()} />
                        : reports.data.length === 0 ? <div className="event-fairplay__empty"><EmptyState kind="form" message={t("manage.fairplay.caseReportNone")} compact /></div>
                        : reports.data.map(report => <p key={report.ID} className="event-fairplay__body">{report.Body || t("fairplay.textErased")}</p>)}
                </section>}
                <ul className="event-fairplay__facts" aria-label={t("manage.fairplay.facts")}>{caseMoments(data, {team: teamName, task}).map((item, index) => <li key={index}><time dateTime={item.at}>{momentText(item.at)}</time><span>{item.text}</span></li>)}</ul>
                {data.Decisions.length > 0 && <section aria-labelledby="fp-decisions"><h3 id="fp-decisions">{t("manage.fairplay.decisions")}</h3>
                    <ul className="event-fairplay__decisions">{data.Decisions.map((item, index) => <li key={index}><b>{outcomeLabel(item.Outcome)}</b> <time dateTime={item.DecidedAt}>{when(item.DecidedAt)}</time>{item.Kind === "revision" ? ` · ${t("manage.fairplay.revision")}` : ""}{data.TextsErased ? <p className="event-fairplay__meta">{t("fairplay.textErased")}</p> : item.Reason && <p>{item.Reason}</p>}</li>)}</ul>
                    {(data.TeamMessage || data.TextsErased && data.TeamNotifiedAt) && <p className="event-fairplay__message">{t("manage.fairplay.teamHeard", {text: data.TeamMessage || t("fairplay.textErased")})}</p>}
                </section>}
                {canDecide && data.Status !== "withdrawn" && !deciding && <div><button type="button" className="ib-btn" onClick={() => setRevising(true)}>{t("manage.fairplay.revise")}</button></div>}
                {deciding && <form method="post" id="fp-decision-form" className="event-fairplay__form" onSubmit={submit} noValidate>
                    <div className={`ib-field${errors.outcome ? " is-invalid" : ""}`}><span className="ib-field__label">{revising ? t("manage.fairplay.reviseTitle") : t("manage.fairplay.decision")}</span>
                        <EventSelect ariaLabel={t("manage.fairplay.decision")} value={outcome === null ? "" : String(outcome)} placeholder={t("manage.fairplay.pickOutcome")}
                            options={OUTCOMES.filter(value => value !== 2 || factTasks.length > 0).map(value => ({value: String(value), label: outcomeAction(value), description: outcomeHint(value)}))}
                            onValueChange={value => {setOutcome(Number(value) as Outcome); setErrors({});}} />
                        {errors.outcome && <p className="ib-field__error" role="alert">{errors.outcome}</p>}
                    </div>
                    {outcome === 2 && <div className={`ib-field${errors.target ? " is-invalid" : ""}`}><span className="ib-field__label">{t("manage.fairplay.whichTask")}</span>
                        {factTasks.length === 1 ? <p className="event-fairplay__body">{task(factTasks[0])}</p>
                            : <EventSelect ariaLabel={t("manage.fairplay.whichTask")} value={taskID} placeholder={t("manage.fairplay.pickTask")} options={factTasks.map(value => ({value, label: task(value)}))} onValueChange={value => {setTaskID(value); setErrors({});}} />}
                        {errors.target && <p className="ib-field__error" role="alert">{errors.target}</p>}</div>}
                    {outcome === 5 && <div className={`ib-field${errors.target ? " is-invalid" : ""}`}><span className="ib-field__label">{t("manage.fairplay.whichPerson")}</span>
                        <EventSelect ariaLabel={t("manage.fairplay.whichPerson")} value={userID} placeholder={t("manage.fairplay.pickPerson")} options={(members.data ?? []).map(member => ({value: member.UserID, label: member.Name || member.Pseudonym || member.Email || member.UserID.slice(0, 8)}))} onValueChange={value => {setUserID(value); setErrors({});}} />
                        {errors.target && <p className="ib-field__error" role="alert">{errors.target}</p>}</div>}
                    <div className={`ib-field${errors.reason ? " is-invalid" : ""}`}>
                        <label className="ib-field__label" htmlFor="fp-reason">{t("manage.fairplay.reason")}</label>
                        <textarea id="fp-reason" className="ib-input" rows={3} maxLength={MAX_FAIRPLAY_REASON} value={reason} aria-invalid={!!errors.reason} aria-describedby={errors.reason ? "fp-reason-error" : undefined} onChange={event => {setReason(event.target.value); setErrors({});}} />
                        {errors.reason && <p className="ib-field__error" id="fp-reason-error" role="alert">{errors.reason}</p>}
                    </div>
                    </form>}
                <ConfirmDialog open={asking} tone="danger" busy={busy} busyLabel={t("common.busy.saving")} onCancel={() => setAsking(false)} onConfirm={() => void send()}
                    title={t("manage.fairplay.confirmTitle")} description={t("manage.fairplay.confirmBody", {outcome: outcomeAction(outcome ?? 0), team: subject?.Name ?? ""})} confirmLabel={t("manage.fairplay.confirm")} />
            </div>}
    </Details>;
}

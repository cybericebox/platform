"use client";

import {useId, useState, type FormEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {Gavel, KeyRound, MessageSquareText, TriangleAlert, Undo2} from "lucide-react";
import {toast} from "react-hot-toast";
import {Details} from "@ui/page/Details";
import {HiddenAnswer} from "@ui/answer/HiddenAnswer";
import {annulManageSolve, decideManageAttempt, emptyAttemptFilters, getAttemptAnswer, getAttemptRightAnswer, getManageAttempts, type AttemptDecision, type ManageAttempt} from "@/api/manageAttempts";
import {applyCorrection, correctionError, previewCorrection} from "@/api/manageCorrections";
import {listTaskWrongMarks} from "@/api/manageChallenges";
import {ManageApiError} from "@/api/manage";
import {ApiErrorCode} from "@/api/apiErrors";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {EventButton} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";
import {tPlural} from "@/i18n/t";
import {useT} from "@/i18n/useT";
import {CorrectionTable} from "./corrections/CorrectionTable";
import {useDraftDirty, useSessionDraftState} from "./manualDraft";
import {PanelBlock} from "./people/PanelBlock";
import {journalTime} from "./journalShared";
import "./people/panel.css";
import "./corrections/corrections.css";

type Action = "accept" | "reject" | "automatic";
const decisionOf: Record<Exclude<Action, "reject">, AttemptDecision> = {accept: "accepted", automatic: "automatic"};

/** How long an opened answer stays on the screen. */
const ANSWER_SECONDS = 30;

/** An answer asked for when its eye is pressed. Once hidden it is forgotten: the next opening is a new query, and every
    eye has its own, so hiding one leaves the others. */
function useEyeAnswer<T>(key: string, attemptID: string, eventID: string, read: () => Promise<T>) {
    const eye = useId();
    const [opened, setOpened] = useState({asked: false, round: 0});
    const answer = useQuery({
        queryKey: [key, eventID, attemptID, eye, opened.round], queryFn: read,
        enabled: opened.asked, retry: false, refetchOnWindowFocus: false, gcTime: 0,
    });
    return {
        answer, hideAfter: ANSWER_SECONDS,
        onShow: () => setOpened(now => ({...now, asked: true})),
        onHide: () => setOpened(now => ({asked: false, round: now.round + 1})),
    };
}

/** The sent answer, behind the eye: asked for when it is opened, forgotten when it hides and with the panel. */
export function SentAnswer({eventID, attemptID}: {eventID: string; attemptID: string}) {
    const t = useT();
    const {answer, ...eye} = useEyeAnswer("event-attempt-answer", attemptID, eventID, () => getAttemptAnswer(eventID, attemptID));
    return <HiddenAnswer {...eye} value={answer.data?.Answer} error={answer.isError ? t("manage.attempts.answerFailed") : undefined} />;
}

/** What was right for this team: only here, behind the eye, forgotten when it hides and with the panel. */
function RightAnswer({eventID, attemptID}: {eventID: string; attemptID: string}) {
    const t = useT();
    const {answer, ...eye} = useEyeAnswer("event-attempt-right-answer", attemptID, eventID, () => getAttemptRightAnswer(eventID, attemptID));
    // Each accepted answer on its own line.
    const value = answer.data && (answer.data.Answers.join("\n") || t("manage.attempts.noRightAnswer"));
    return <span className="event-attempt__right"><HiddenAnswer {...eye} value={value} label={t("manage.attempts.showRightAnswer")} error={answer.isError ? t("manage.attempts.answerFailed") : undefined} /></span>;
}

/**
 * One attempt beside the table: what was sent and what can be done about it. An answer that does not count can be
 * counted for this attempt, or accepted for the task, which counts it for everyone who sent the same.
 */
export function AttemptDetails({eventID, attempt, who, offset, canManage, teamMode, tag, points, onChanged, onClose}: {
    eventID: string; attempt: ManageAttempt; who: string; offset: string; canManage: boolean; teamMode: boolean;
    tag: React.ReactNode; points: string; onChanged: () => void; onClose: () => void;
}) {
    const t = useT();
    const queryClient = useQueryClient();
    const [draft, setDraft] = useSessionDraftState<{id: string; reason: string} | null>("attempt-decision", null, {open: true});
    const reason = draft?.id === attempt.ID ? draft.reason : "";
    const [error, setError] = useState("");
    const [everyone, setEveryone] = useState(false);
    const [notify, setNotify] = useState(true);
    const [busy, setBusy] = useState<Action | null>(null);
    // The window of «Не зараховувати»; `all`: the other counted answers of the team go with this one.
    const [confirm, setConfirm] = useState<{all: boolean; error?: string} | null>(null);
    useDraftDirty("attempt-decision", !!reason.trim());

    const marks = useQuery({queryKey: ["event-task-marks", eventID], queryFn: () => listTaskWrongMarks(eventID), retry: false, refetchOnWindowFocus: false});
    const mark = marks.data?.find(item => item.ChallengeID === attempt.EventChallengeID);
    // Who else it would count for. A choice or a matching question refuses a typed answer: then the box is not offered.
    const request = {ChallengeID: attempt.EventChallengeID, Kind: "answer" as const, AttemptID: attempt.ID};
    const preview = useQuery({
        queryKey: ["event-attempt-preview", eventID, attempt.EventChallengeID, attempt.ID], queryFn: () => previewCorrection(eventID, request),
        enabled: canManage && !attempt.Correct && attempt.AnswerAvailable, retry: false, refetchOnWindowFocus: false, staleTime: 30_000,
    });
    // Every team whose answer this would count: those who get the task now and those who would have had it sooner.
    const teams = preview.data ? preview.data.TeamsNewlySolved + preview.data.TeamsSolvedEarlier : 0;
    const forAll = everyone && !!preview.data && teams > 0;

    // How many answers of the team count for this task: with more than one, taking one back leaves the task solved.
    const counted = useQuery({
        queryKey: ["event-attempt-counted", eventID, attempt.EventTeamID, attempt.EventChallengeID],
        queryFn: () => getManageAttempts(eventID, {...emptyAttemptFilters, teamID: attempt.EventTeamID, challengeID: attempt.EventChallengeID, correct: true}, null),
        enabled: !!confirm, retry: false, refetchOnWindowFocus: false, gcTime: 0,
    });
    const several = (counted.data?.Total ?? 0) > 1;

    async function act(action: Exclude<Action, "reject">) {
        if (busy || !canManage) return;
        if (!reason.trim()) {setError(t("manage.corrections.reasonRequired")); return;}
        setError("");
        setBusy(action);
        try {
            if (action === "accept" && forAll) {
                await applyCorrection(eventID, {...request, Reason: reason.trim(), Fingerprint: preview.data!.Fingerprint, Notify: notify});
                await Promise.all(["event-question-corrections", "event-management-moderator-results", "event-attempt-preview"].map(key => queryClient.invalidateQueries({queryKey: [key, eventID]})));
            } else await decideManageAttempt(eventID, attempt.ID, decisionOf[action], reason.trim());
            setDraft(null);
            setEveryone(false);
            onChanged();
            toast.success(t("manage.attempts.decisionSaved"));
        } catch (failure) {
            // The results moved while the table was on screen: read it again and ask once more.
            if (failure instanceof ManageApiError && failure.code === correctionError.resultsChanged) {
                setError(t("manage.corrections.changed"));
                void preview.refetch();
            } else toastFailure(failure, t("manage.attempts.decisionSaveFailed"));
        } finally {setBusy(null);}
    }

    async function takeBack() {
        if (!confirm || busy) return;
        const all = several && confirm.all;
        setBusy("reject");
        try {
            if (all) {
                const result = await annulManageSolve(eventID, attempt.EventTeamID, attempt.EventChallengeID, reason.trim());
                toast.success(t("manage.attempts.annul.done", {count: result.Rejected}));
            } else {
                await decideManageAttempt(eventID, attempt.ID, "rejected", reason.trim());
                toast.success(t("manage.attempts.decisionSaved"));
            }
            setDraft(null);
            setConfirm(null);
            onChanged();
            await queryClient.invalidateQueries({queryKey: ["event-management-moderator-results", eventID]});
        } catch (failure) {
            const message = failure instanceof ManageApiError && failure.code === ApiErrorCode.NothingToAnnul ? t("manage.attempts.annul.nothing") : t("manage.attempts.decisionSaveFailed");
            setConfirm(current => current && {...current, error: message});
        } finally {setBusy(null);}
    }

    const manual = attempt.Decision !== "automatic";
    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!attempt.Correct) {void act("accept"); return;}
        // Taking an answer back asks first; the reason is the one written in the panel.
        if (!reason.trim()) {setError(t("manage.corrections.reasonRequired")); return;}
        setConfirm({all: false});
    };
    const actions = canManage ? <>
        {manual && <EventButton type="button" className="ib-btn" busy={busy === "automatic"} busyLabel={t("common.busy.saving")} disabled={!!busy} onClick={() => void act("automatic")}><Undo2 size={16} aria-hidden="true" />{t("manage.attempts.backToAutomatic")}</EventButton>}
        {attempt.Correct
            ? <EventButton type="submit" form="attempt-decision" className="ib-btn ib-btn--danger" busy={busy === "reject"} busyLabel={t("common.busy.saving")} disabled={!!busy}>{t("manage.attempts.takeBack")}</EventButton>
            : <EventButton type="submit" form="attempt-decision" className="ib-btn ib-btn--primary" busy={busy === "accept"} busyLabel={t("common.busy.saving")} disabled={!!busy}>{t("manage.attempts.accept")}</EventButton>}
    </> : undefined;

    return <Details title={attempt.ChallengeName || t("manage.attempts.challenge")} onClose={onClose} actions={actions}
        meta={t("manage.attempts.detailMeta", {name: teamMode && attempt.ParticipantName ? t("manage.attempts.teamWithRealName", {name: who, realName: attempt.ParticipantName}) : who, time: journalTime().format(new Date(attempt.ReceivedAt)), offset})}>
        {mark && <p className="event-attempt__wrong"><TriangleAlert size={16} aria-hidden="true" /><span>{t("manage.challenges.task.wrong.tip", {comment: mark.Comment})}</span></p>}
        <dl className="event-attempt__facts">
            <div><dt>{t("manage.attempts.currentResult")}</dt><dd>{tag}</dd></div>
            <div><dt>{t("manage.attempts.automaticCheck")}</dt><dd>{attempt.AutomaticCorrect ? t("manage.attempts.right") : t("manage.attempts.wrong")}</dd></div>
            <div><dt>{t("manage.attempts.col.points")}</dt><dd>{points}</dd></div>
            <div><dt>{t("manage.attempts.col.attempts")}</dt><dd>{attempt.AttemptsAllowed === null ? attempt.AttemptsUsed : t("manage.attempts.usedOf", {used: attempt.AttemptsUsed, allowed: attempt.AttemptsAllowed})}</dd></div>
        </dl>
        {attempt.AnswerAvailable && <PanelBlock id="attempt-answer" icon={MessageSquareText} title={t("manage.attempts.answer")}>
            <SentAnswer key={attempt.ID} eventID={eventID} attemptID={attempt.ID} />
        </PanelBlock>}
        {attempt.AnswerAvailable && <PanelBlock id="attempt-right-answer" icon={KeyRound} title={t("manage.attempts.rightAnswer")}>
            <RightAnswer key={attempt.ID} eventID={eventID} attemptID={attempt.ID} />
        </PanelBlock>}
        {(canManage || attempt.DecisionReason) && <PanelBlock id="attempt-decision" icon={Gavel} title={t("manage.attempts.decision")}>
            {attempt.DecisionReason && <p className="event-attempt__previous"><strong>{t("manage.attempts.previousReason")}</strong> {attempt.DecisionReason}</p>}
            {canManage && <form method="post" id="attempt-decision" className="event-attempt__form" onSubmit={submit} noValidate>
                <div className={`ib-field${error ? " is-invalid" : ""}`}>
                    <label className="ib-field__label" htmlFor="attempt-reason">{t("manage.attempts.reason")}</label>
                    <textarea id="attempt-reason" className="ib-input" rows={3} maxLength={1000} value={reason} placeholder={t("manage.attempts.reasonPlaceholder")}
                        aria-invalid={!!error} aria-describedby={error ? "attempt-reason-error" : undefined} onChange={change => {setDraft({id: attempt.ID, reason: change.target.value}); setError("");}} />
                    {error && <p className="ib-field__error" id="attempt-reason-error" role="alert">{error}</p>}
                </div>
                {!attempt.Correct && teams > 0 && <EventCheckbox className="event-attempt__check" checked={everyone} onCheckedChange={setEveryone}
                    label={<span>{tPlural("manage.attempts.everyone", teams)}<small>{t("manage.attempts.everyoneNote")}</small></span>} />}
                {forAll && preview.data && <>
                    {preview.data.Teams.length > 0 && <CorrectionTable teams={preview.data.Teams} />}
                    {preview.data.TeamsInformed > 0 && <EventCheckbox className="event-attempt__check" checked={notify} onCheckedChange={setNotify} label={t("manage.corrections.notify")} />}
                </>}
            </form>}
        </PanelBlock>}
        <ConfirmDialog open={!!confirm} onCancel={() => setConfirm(null)} tone="danger" busy={busy === "reject"} busyLabel={t("common.busy.saving")} disabled={!counted.data}
            error={confirm?.error ?? (counted.isError ? t("manage.attempts.takeBackDialog.countFailed") : undefined)} title={t("manage.attempts.takeBackDialog.title")}
            description={several && !confirm?.all ? t("manage.attempts.takeBackDialog.keeps") : t("manage.attempts.takeBackDialog.removes")}
            confirmLabel={t("manage.attempts.takeBack")} onConfirm={() => void takeBack()}>
            {several && <EventCheckbox checked={!!confirm?.all} onCheckedChange={all => setConfirm(current => current && {...current, all})}
                label={t(teamMode ? "manage.attempts.takeBackDialog.allTeam" : "manage.attempts.takeBackDialog.allParticipant")} />}
        </ConfirmDialog>
    </Details>;
}

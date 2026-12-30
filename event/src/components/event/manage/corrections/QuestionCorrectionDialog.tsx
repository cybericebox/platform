"use client";

import {EventCheckbox} from "@/components/ui/EventCheckbox";
import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useRef, useState, type FormEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {ManageApiError} from "@/api/manage";
import {apiErrorText} from "@/api/apiErrors";
import {applyCorrection, correctionError, listCorrections, listQuestionChoices, MAX_CORRECTION_REASON, previewCorrection, type Correction, type CorrectionChoice, type CorrectionKind, type CorrectionMode, type CorrectionPreview, type CorrectionRequest, type QuestionChoiceVariant} from "@/api/manageCorrections";
import {DialogModal} from "@/components/event/DialogModal";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {choiceInput, noChoice, type Choice} from "@/components/event/challenges/answerChoice";
import {EventButton} from "@/components/ui/EventButton";
import {t} from "@/i18n/t";
import {ChoiceCorrection, choiceAnswerOf} from "./ChoiceCorrection";
import {choiceWords} from "./choiceWords";
import {CorrectionTable, previewFacts} from "./CorrectionTable";
import "./corrections.css";

type Fields = {answer?: string; mode?: string; reason?: string};
const codeOf = (error: unknown) => error instanceof ManageApiError ? error.code : undefined;
const pause = (seconds: number) => new Promise<void>(resolve => setTimeout(resolve, seconds * 1000));
// The wait before the one automatic retry of a preview the server refused with a 429: what Retry-After says, within reason.
const retryDelay = (retryAfter: number | undefined) => Math.min(Math.max(retryAfter ?? 2, 1), 15);

// A correction of a question (accept one more answer, withdraw the question, undo an earlier correction) in two steps:
// what it takes, then what changes (the table of places) with the reason and the confirmation.
export function QuestionCorrectionDialog({kind: asked, eventID, challengeID, challengeName, open, onClose}: {eventID: string; challengeID: string; challengeName: string; open: boolean; onClose: () => void;
    /** The action chosen before the window opens; without it (the attempts journal) the window asks first. */
    kind?: CorrectionKind}) {
    const t = useT()
    const queryClient = useQueryClient();
    const [answer, setAnswer] = useState("");
    const [variantIndex, setVariantIndex] = useState<number | null>(null);
    const [choice, setChoice] = useState<Choice>(noChoice);
    const [chosenKind, setKind] = useState<CorrectionKind>("answer");
    const kind = asked ?? chosenKind;
    // Opened from the attempts (no action chosen beforehand): a right answer is shown nowhere there.
    const concealed = !asked;
    const [mode, setMode] = useState<CorrectionMode>("keep");
    const [undoID, setUndoID] = useState("");
    const [reason, setReason] = useState("");
    // The teams are told by default; the organizer may switch it off for this correction.
    const [notify, setNotify] = useState(true);
    const [preview, setPreview] = useState<CorrectionPreview | null>(null);
    const [busy, setBusy] = useState<"" | "preview" | "apply">("");
    const [errors, setErrors] = useState<Fields>({});
    const [notice, setNotice] = useState("");
    // A calm line (not an error) while the preview waits for its one retry.
    const [waiting, setWaiting] = useState("");
    const closedRef = useRef(false);
    const history = useQuery({queryKey: ["event-question-corrections", eventID, challengeID], queryFn: () => listCorrections(eventID, challengeID), enabled: open, retry: false, refetchOnWindowFocus: false});
    // A choice or a matching question answers with its items; the server refuses them for a typed one, which takes text.
    const choices = useQuery({queryKey: ["event-question-choices", eventID, challengeID], queryFn: () => listQuestionChoices(eventID, challengeID), enabled: open, retry: false, refetchOnWindowFocus: false});
    const typed = codeOf(choices.error) === correctionError.notApplicable;
    const variants = choices.data?.Variants ?? [];
    const variant = variants.find(item => item.VariantIndex === variantIndex) ?? variants[0];
    const picked = choices.data && variant ? choiceInput(choiceAnswerOf(choices.data.Type, variant), choice) as CorrectionChoice | null : null;
    // Only a correction that still stands can be undone; opened from a task, the undo takes back its withdrawal.
    const earlier = (history.data ?? []).filter(item => item.Standing && (asked === "undo" ? item.Kind === "withdraw" : item.Kind !== "undo"));
    const undo = undoID || (asked === "undo" && earlier.length === 1 ? earlier[0].ID : "");

    const request = (): CorrectionRequest => ({ChallengeID: challengeID, Kind: kind, ...(kind !== "answer" ? {} : picked && variant ? {Choice: picked, VariantIndex: variant.VariantIndex} : {Answer: answer.trim()}), ...(kind === "withdraw" ? {Mode: mode} : {}), ...(kind === "undo" ? {CorrectionID: undo} : {})});

    // The preview is the heavy read of the server: it answers 429 when another one runs or when it takes too long. Ask once more after
    // the time the server names; a second refusal goes to the caller as the error it is.
    async function previewWithRetry(next: CorrectionRequest): Promise<CorrectionPreview> {
        try { return await previewCorrection(eventID, next); }
        catch (failure) {
            if (!(failure instanceof ManageApiError) || failure.status !== 429 || closedRef.current) throw failure;
            setWaiting(t("manage.corrections.previewRetrying"));
            try {
                await pause(retryDelay(failure.retryAfter));
                if (closedRef.current) throw failure;
                return await previewCorrection(eventID, next);
            } finally { setWaiting(""); }
        }
    }
    function fieldProblems(failure: unknown): boolean {
        const code = codeOf(failure);
        if (code === correctionError.answer) { setErrors({answer: t("manage.corrections.answerInvalid")}); return true; }
        if (code === correctionError.mode) { setErrors({mode: t("manage.corrections.modeRequired")}); return true; }
        return false;
    }
    async function toPreview(event?: FormEvent) {
        event?.preventDefault();
        if (busy) return;
        const next: Fields = {};
        if (kind === "answer" && typed && !answer.trim()) next.answer = t("manage.corrections.answerRequired");
        if (kind === "answer" && !typed) {
            // The answers are still loading, or did not load: the field says so itself.
            if (!choices.data || !variant) return;
            if (!picked) next.answer = t(choices.data.Type === "match" ? "challenges.answers.emptyMatch" : choices.data.Type === "many" ? "challenges.answers.emptyMany" : "challenges.answers.emptyOne");
        }
        if (kind === "undo" && !undo) next.answer = t("manage.corrections.pickOne");
        setErrors(next); setNotice("");
        if (Object.keys(next).length) return;
        closedRef.current = false;
        setBusy("preview");
        try { setPreview(await previewWithRetry(request())); }
        catch (failure) {
            const code = codeOf(failure);
            if (failure instanceof ManageApiError && failure.status === 429) setNotice(apiErrorText(failure, t("manage.corrections.previewFailed")));
            else if (!fieldProblems(failure)) setNotice(code === correctionError.withdrawn ? t("manage.corrections.withdrawn") : code === correctionError.notApplicable || code === correctionError.none ? t("manage.corrections.notApplicable") : t("manage.corrections.previewFailed"));
        } finally { setBusy(""); }
    }
    async function confirm(event: FormEvent) {
        event.preventDefault();
        if (busy || !preview) return;
        if (!reason.trim()) { setErrors({reason: t("manage.corrections.reasonRequired")}); return; }
        setErrors({}); setNotice(""); setBusy("apply");
        try {
            await applyCorrection(eventID, {...request(), Reason: reason.trim(), Fingerprint: preview.Fingerprint, Notify: notify});
            await Promise.all([queryClient.invalidateQueries({queryKey: ["event-manage-attempts", eventID]}), queryClient.invalidateQueries({queryKey: ["event-question-corrections", eventID]}), queryClient.invalidateQueries({queryKey: ["event-question-choices", eventID]}), queryClient.invalidateQueries({queryKey: ["event-management-moderator-results", eventID]})]);
            toast.success(t("manage.corrections.done"));
            close();
        } catch (failure) {
            const code = codeOf(failure);
            if (code === correctionError.resultsChanged) {
                // The results moved while the window was open: show the new table and ask again.
                setNotice(t("manage.corrections.changed"));
                try { setPreview(await previewWithRetry(request())); } catch { setPreview(null); }
            } else if (code === correctionError.reason) setErrors({reason: t("manage.corrections.reasonInvalid")});
            else if (!fieldProblems(failure)) setNotice(code === correctionError.withdrawn ? t("manage.corrections.withdrawn") : code === correctionError.notApplicable ? t("manage.corrections.notApplicable") : t("manage.corrections.applyFailed"));
        } finally { setBusy(""); }
    }
    function close() {
        if (busy) return;
        closedRef.current = true;
        setPreview(null); setReason(""); setAnswer(""); setVariantIndex(null); setChoice(noChoice); setErrors({}); setNotice(""); setKind("answer"); setMode("keep"); setUndoID(""); setNotify(true);
        onClose();
    }

    const kinds: Array<{value: CorrectionKind; label: string; note: string}> = [
        {value: "answer", label: t("manage.corrections.kind.answer"), note: t("manage.corrections.kind.answerNote")},
        {value: "withdraw", label: t("manage.corrections.kind.withdraw"), note: t("manage.corrections.kind.withdrawNote")},
        ...(earlier.length ? [{value: "undo" as const, label: t("manage.corrections.kind.undo"), note: t("manage.corrections.kind.undoNote")}] : []),
    ];
    const footer = preview
        ? <><button type="button" className="ib-btn" disabled={!!busy} onClick={() => {setPreview(null); setNotice(""); setErrors({});}}>{t("common.back")}</button>
            <EventButton type="submit" form="correction-confirm" className="ib-btn ib-btn--primary" busy={busy === "apply"} busyLabel={t("common.busy.saving")}>{t("manage.corrections.confirm")}</EventButton></>
        : <><button type="button" className="ib-btn" disabled={!!busy} onClick={close}>{t("common.cancel")}</button>
            <EventButton type="submit" form="correction-choose" className="ib-btn ib-btn--primary" busy={busy === "preview"} busyLabel={t("manage.corrections.checking")}>{t("manage.corrections.next")}</EventButton></>;

    return <DialogModal open={open} onClose={close} size="lg" title={t(asked === "undo" ? "manage.challenges.task.unwithdraw" : asked ? `manage.corrections.kind.${asked}` : "manage.corrections.title")} description={challengeName} footer={footer}>
        {notice && <p className="ib-form__error" role="alert">{notice}</p>}
        {waiting && <p className="event-correction__nothing" role="status">{waiting}</p>}
        {!preview ? <form method="post" id="correction-choose" className="event-correction" onSubmit={event => void toPreview(event)} noValidate>
            {asked ? <p className="event-correction__note">{t(`manage.corrections.kind.${asked}Note`)}</p> : <fieldset className="event-correction__kinds">
                <legend className="event-manage-visually-hidden">{t("manage.corrections.title")}</legend>
                <div className="event-manage-choice-group">{kinds.map(item => <label key={item.value}><input type="radio" name="correction-kind" checked={kind === item.value} onChange={() => {setKind(item.value); setErrors({});}} /><span><strong>{item.label}</strong><small>{item.note}</small></span></label>)}</div>
            </fieldset>}
            {kind === "answer" && choices.isPending && <EventLoading compact />}
            {kind === "answer" && choices.isError && !typed && <EventLoadError compact message={t("manage.corrections.choicesFailed")} error={choices.error} onRetry={() => void choices.refetch()} />}
            {kind === "answer" && choices.data && variant && <ChoiceCorrection type={choices.data.Type} variants={variants} variant={variant} value={choice} error={errors.answer}
                concealed={concealed}
                onVariant={index => {setVariantIndex(index); setChoice(noChoice); setErrors({});}} onChange={next => {setChoice(next); setErrors({});}} />}
            {kind === "answer" && typed && <div className={`ib-field${errors.answer ? " is-invalid" : ""}`}>
                <label className="ib-field__label" htmlFor="correction-answer">{t("manage.corrections.answer")}</label>
                <input id="correction-answer" className="ib-input" value={answer} maxLength={500} aria-invalid={!!errors.answer} aria-describedby={errors.answer ? "correction-answer-error" : undefined} onChange={event => {setAnswer(event.target.value); setErrors({});}} />
                {errors.answer && <p className="ib-field__error" id="correction-answer-error" role="alert">{errors.answer}</p>}
            </div>}
            {kind === "withdraw" && <fieldset className={`event-correction__mode${errors.mode ? " is-invalid" : ""}`} aria-invalid={!!errors.mode}>
                <legend className="event-manage-visually-hidden">{t("manage.corrections.modeLegend")}</legend>
                <div className="event-manage-choice-group">
                    <label><input type="radio" name="correction-mode" checked={mode === "keep"} onChange={() => setMode("keep")} /><span><strong>{t("manage.corrections.mode.keep")}</strong><small>{t("manage.corrections.mode.keepNote")}</small></span></label>
                    <label><input type="radio" name="correction-mode" checked={mode === "void"} onChange={() => setMode("void")} /><span><strong>{t("manage.corrections.mode.void")}</strong><small>{t("manage.corrections.mode.voidNote")}</small></span></label>
                </div>
                {errors.mode && <p className="ib-field__error" role="alert">{errors.mode}</p>}
            </fieldset>}
            {kind === "undo" && <fieldset className={`event-correction__undo${errors.answer ? " is-invalid" : ""}`}>
                <legend className="event-manage-visually-hidden">{t("manage.corrections.kind.undo")}</legend>
                <div className="event-manage-choice-group">{earlier.map(item => <label key={item.ID}><input type="radio" name="correction-undo" checked={undo === item.ID} onChange={() => {setUndoID(item.ID); setErrors({});}} /><span><strong>{concealed && item.Kind === "answer" ? t("manage.corrections.line.choice") : correctionLine(item, variants)}</strong><small>{[new Date(item.CreatedAt).toLocaleString(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"}), item.Reason].filter(Boolean).join(" · ")}</small></span></label>)}</div>
                {errors.answer && <p className="ib-field__error" role="alert">{errors.answer}</p>}
            </fieldset>}
        </form> : <form method="post" id="correction-confirm" className="event-correction" onSubmit={event => void confirm(event)} noValidate>
            <PreviewBody preview={preview} notify={notify} />
            {preview.TeamsInformed > 0 && <EventCheckbox checked={notify} onCheckedChange={setNotify} label={t("manage.corrections.notify")} />}
            <div className={`ib-field${errors.reason ? " is-invalid" : ""}`}>
                <label className="ib-field__label" htmlFor="correction-reason">{t("manage.corrections.reason")}</label>
                <textarea id="correction-reason" className="ib-input" rows={3} maxLength={MAX_CORRECTION_REASON} value={reason} aria-invalid={!!errors.reason} aria-describedby={errors.reason ? "correction-reason-error" : undefined} onChange={event => {setReason(event.target.value); setErrors({});}} />
                {errors.reason && <p className="ib-field__error" id="correction-reason-error" role="alert">{errors.reason}</p>}
            </div>
        </form>}
    </DialogModal>;
}

export function correctionLine(item: Pick<Correction, "Kind" | "Answer" | "Choice" | "VariantIndex" | "Mode">, variants: QuestionChoiceVariant[] = []): string {
    if (item.Kind === "answer" && item.Choice) {
        const words = choiceWords(variants.find(variant => variant.VariantIndex === item.VariantIndex), item.Choice);
        return words ? t("manage.corrections.line.answer", {answer: words}) : t("manage.corrections.line.choice");
    }
    if (item.Kind === "answer") return t("manage.corrections.line.answer", {answer: item.Answer ?? ""});
    if (item.Kind === "withdraw") return item.Mode === "void" ? t("manage.corrections.line.withdrawVoid") : t("manage.corrections.line.withdrawKeep");
    return t("manage.corrections.line.undo");
}

function PreviewBody({preview, notify}: {preview: CorrectionPreview; notify: boolean}) {
    const t = useT()
    const facts = previewFacts(notify ? preview : {...preview, TeamsInformed: 0});
    return <>
        {facts.length > 0 ? <ul className="event-correction__facts">{facts.map(fact => <li key={fact}>{fact}</li>)}</ul> : <p className="event-correction__nothing">{t("manage.corrections.nothing")}</p>}
        {preview.Teams.length > 0 && <CorrectionTable teams={preview.Teams} />}
    </>;
}

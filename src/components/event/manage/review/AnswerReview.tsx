"use client";

import {useEffect, useRef, useState, type FormEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {decideManageAttempt, getReviewQueue, type ManageAttempt} from "@/api/manageAttempts";
import {getCurrentUser} from "@/api/clientAuth";
import {EventRichTextView} from "@/components/event/content/EventRichTextView";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventButton} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";
import {t} from "@/i18n/t";
import {alreadyDecided, decisionTime, inQueueOrder, reviewCountKey, reviewKey, type AlreadyDecided} from "./reviewModel";

const REASON_MAX = 1000;
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("uk-UA", {hour: "2-digit", minute: "2-digit", hour12: false});

// «Відповіді на перевірку»: the answers to reviewed questions that wait for a verdict, one at a time, the oldest first.
// A verdict opens the next answer by itself. The reason is the one thing a returned answer needs: the team reads it.
export function AnswerReview() {
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const queue = useQuery({queryKey: reviewKey(eventID), queryFn: () => getReviewQueue(eventID), retry: false, refetchInterval: 15000, refetchOnWindowFocus: true});
    const me = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, retry: false, refetchOnWindowFocus: false}).data;
    // The answer on the screen stays until the person moves on: a refresh of the queue never swaps it for another.
    const [pinned, setPinned] = useState<ManageAttempt | null>(null);
    const [conflict, setConflict] = useState<AlreadyDecided | null>(null);
    const items = inQueueOrder(queue.data?.Items ?? []);
    if (!pinned && items[0]) setPinned(items[0]);
    // The queue's own copy is newer (its latest verdict); without it the answer was decided by somebody else meanwhile.
    const fresh = pinned ? items.find(item => item.ID === pinned.ID) ?? null : null;
    const current = fresh ?? pinned;
    const decidedElsewhere = !!pinned && !fresh;

    function forget(attemptID: string) {
        queryClient.setQueryData(reviewKey(eventID), (page: typeof queue.data) => page ? {...page, Items: page.Items.filter(item => item.ID !== attemptID), Total: Math.max(0, page.Total - 1)} : page);
        void queryClient.invalidateQueries({queryKey: reviewCountKey(eventID)});
        setPinned(null);
    }
    function conflicted(attemptID: string, info: AlreadyDecided) {
        setConflict(info);
        forget(attemptID);
        void queryClient.invalidateQueries({queryKey: reviewKey(eventID)});
    }

    if (queue.isError && !queue.data) return <EventLoadError message={t("manage.review.loadFailed")} error={queue.error} onRetry={() => void queue.refetch()} />;
    if (!queue.data) return <EventLoading event={event} />;
    return <div className="event-manage-settings event-review">
        <header className="event-manage-heading"><div className="event-review__title"><h1>{t("manage.nav.answerReview")}</h1>{queue.data.Total > 0 && <span className="ib-counter ib-counter--quiet" aria-label={t("manage.review.waiting", {count: queue.data.Total})}>{queue.data.Total}</span>}</div></header>
        {conflict && <p className="ib-form__error event-review__conflict" role="alert">{conflict.by && conflict.by === me?.ID ? t("manage.review.decidedByYou", {time: decisionTime(conflict.at)}) : conflict.byName ? t("manage.review.decidedByName", {name: conflict.byName, time: decisionTime(conflict.at)}) : t("manage.review.decidedByOther", {time: decisionTime(conflict.at)})}</p>}
        {!current ? <section className="event-manage-section event-review__empty"><EmptyState message={t("manage.review.empty")} /></section>
            : <div className="event-review__grid">
                <ReviewCard key={current.ID} attempt={current} eventID={eventID} canManage={canManage} decided={decidedElsewhere} onNext={() => {setConflict(null); setPinned(null);}} onDecided={() => {setConflict(null); forget(current.ID);}} onConflict={info => conflicted(current.ID, info)} />
                {items.filter(item => item.ID !== current.ID).length > 0 && <nav className="event-manage-section event-review__queue" aria-label={t("manage.review.queue")}>
                    {items.filter(item => item.ID !== current.ID).slice(0, 8).map(item => <button type="button" key={item.ID} className="event-review__next" onClick={() => {setConflict(null); setPinned(item);}}><b>{item.TeamName}</b><small>{item.ChallengeName}</small><span className="ib-num">{timeOf(item.ReceivedAt)}</span></button>)}
                </nav>}
            </div>}
    </div>;
}

// The question as it was asked, folded to four lines with «Показати все» when it is longer.
function AskedQuestion({description, id}: {description: unknown; id: string}) {
    const [open, setOpen] = useState(false);
    const [long, setLong] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const element = box.current;
        if (element) setLong(element.scrollHeight > element.clientHeight + 1);
    }, [description, open]);
    if (!description) return null;
    return <div className="event-review__asked">
        <div ref={box} id={`asked-${id}`} className={`event-review__question${open ? " is-open" : ""}`}><EventRichTextView value={description} /></div>
        {(long || open) && <button type="button" className="event-review__more" aria-expanded={open} aria-controls={`asked-${id}`} onClick={() => setOpen(value => !value)}>{open ? t("manage.review.showLess") : t("manage.review.showAll")}</button>}
    </div>;
}

function ReviewCard({attempt, eventID, canManage, decided = false, onNext, onDecided, onConflict}: {attempt: ManageAttempt; eventID: string; canManage: boolean; decided?: boolean; onNext: () => void; onDecided: () => void; onConflict: (info: AlreadyDecided) => void}) {
    const [reason, setReason] = useState("");
    // The reason field appears only when the answer is being returned: accepting needs none.
    const [returning, setReturning] = useState(false);
    const [missing, setMissing] = useState(false);
    const [busy, setBusy] = useState<"" | "accepted" | "rejected">("");
    const heading = useRef<HTMLHeadingElement>(null);
    const field = useRef<HTMLTextAreaElement>(null);
    // The next answer opens with the reading position at its start.
    useEffect(() => { heading.current?.focus({preventScroll: true}); }, []);
    useEffect(() => { if (returning) field.current?.focus(); }, [returning]);

    async function decide(decision: "accepted" | "rejected") {
        if (busy || decided) return;
        if (decision === "rejected" && !reason.trim()) { setMissing(true); field.current?.focus(); return; }
        setBusy(decision);
        try {
            await decideManageAttempt(eventID, attempt.ID, decision, decision === "rejected" ? reason.trim() : "", attempt.DecisionID);
            onDecided();
        } catch (failure) {
            const decided = alreadyDecided(failure);
            if (decided) onConflict(decided); else { toastFailure(failure, t("manage.review.decideFailed")); setBusy(""); }
        }
    }
    function submit(event: FormEvent) { event.preventDefault(); void decide("rejected"); }

    return <section className="event-manage-section event-review__card" aria-labelledby={`review-${attempt.ID}`}>
        <h2 id={`review-${attempt.ID}`} ref={heading} tabIndex={-1}>{attempt.TeamName}</h2>
        <p className="event-review__meta">{[attempt.BigTaskName, attempt.ChallengeName].filter(Boolean).join(" · ")} · <span className="ib-num">{timeOf(attempt.ReceivedAt)}</span>{attempt.ParticipantName && attempt.ParticipantName !== attempt.TeamName ? ` · ${attempt.ParticipantName}` : ""}</p>
        <AskedQuestion description={attempt.QuestionText} id={attempt.ID} />
        {attempt.Answer === null ? <p className="event-review__answer is-hidden">{t("manage.review.noRight")}</p> : <div className="event-review__answer" tabIndex={0} role="group" aria-label={t("manage.review.answer")}>{attempt.Answer}</div>}
        <form className="event-review__form" onSubmit={submit} noValidate>
            {returning && <div className={`ib-field${missing ? " is-invalid" : ""}`}>
                <label className="ib-field__label" htmlFor={`reason-${attempt.ID}`}>{t("manage.review.reason")}</label>
                <textarea ref={field} id={`reason-${attempt.ID}`} className="ib-input" rows={3} maxLength={REASON_MAX} value={reason} disabled={!canManage || decided}
                    aria-invalid={missing} aria-describedby={`reason-${attempt.ID}-hint${missing ? ` reason-${attempt.ID}-error` : ""}`}
                    onChange={event => {setReason(event.target.value); setMissing(false);}} />
                <p className="ib-field__hint" id={`reason-${attempt.ID}-hint`}>{t("manage.review.reasonHint")}</p>
                {missing && <p className="ib-field__error" id={`reason-${attempt.ID}-error`} role="alert">{t("manage.review.reasonRequired")}</p>}
            </div>}
            {decided && <p className="ib-form__error" role="status">{t("manage.review.alreadyReviewed")}</p>}
            <div className="event-review__actions">
                {decided ? <EventButton type="button" className="ib-btn ib-btn--primary" onClick={onNext}>{t("manage.review.nextAnswer")}</EventButton> : returning ? <>
                    <EventButton type="submit" className="ib-btn ib-btn--primary" disabled={!canManage || !!busy} busy={busy === "rejected"} busyLabel={t("common.busy.saving")}>{t("manage.review.return")}</EventButton>
                    <button type="button" className="ib-btn" disabled={!!busy} onClick={() => {setReturning(false); setMissing(false); setReason("");}}>{t("common.cancel")}</button>
                </> : <>
                    <button type="button" className="ib-btn" disabled={!canManage || !!busy} onClick={() => setReturning(true)}>{t("manage.review.return")}</button>
                    <EventButton type="button" className="ib-btn ib-btn--primary" disabled={!canManage || !!busy} busy={busy === "accepted"} busyLabel={t("common.busy.saving")} onClick={() => void decide("accepted")}>{t("manage.review.accept")}</EventButton>
                </>}
            </div>
        </form>
    </section>;
}

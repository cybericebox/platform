"use client";

import {useState, type FormEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {TriangleAlert} from "lucide-react";
import {toast} from "react-hot-toast";
import {listTaskWrongMarks, markTaskWrong, TASK_MARK_COMMENT_MAX, unmarkTaskWrong, type TaskWrongMark} from "@/api/manageChallenges";
import {DialogModal} from "@/components/event/DialogModal";
import {EventButton} from "@/components/ui/EventButton";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {toastFailure} from "@/components/ui/toastApiError";
import {useT} from "@/i18n/useT";

const marksKey = (eventID: string) => ["event-task-marks", eventID];

/** The mark of one task and the way to take it off. One list serves every row of the event. */
export function useWrongMark(eventID: string, attachmentID: string, challengeID: string) {
    const t = useT();
    const client = useQueryClient();
    const marks = useQuery({queryKey: marksKey(eventID), queryFn: () => listTaskWrongMarks(eventID), retry: false, refetchOnWindowFocus: false});
    const mark = marks.data?.find(item => item.ChallengeID === challengeID);
    async function unmark() {
        // Shown at once; a refusal brings the mark back.
        await client.cancelQueries({queryKey: marksKey(eventID)});
        client.setQueryData<TaskWrongMark[]>(marksKey(eventID), list => list?.filter(item => item.ChallengeID !== challengeID));
        try {
            await unmarkTaskWrong(eventID, attachmentID, challengeID);
        } catch (failure) {
            toastFailure(failure, t("manage.challenges.task.wrong.unmarkFailed"));
            void client.invalidateQueries({queryKey: marksKey(eventID)});
        }
    }
    return {mark, unmark};
}

/** The quiet sign on the row of a marked task: an icon, so the name keeps its room beside the panel; what is wrong is in
    its tooltip. */
export function WrongMarkSign({comment}: {comment: string}) {
    const t = useT();
    const text = t("manage.challenges.task.wrong.tip", {comment});
    return <EventTooltip content={text}>{() => <span className="event-task__wrong" role="img" tabIndex={0} aria-label={text}>
        <TriangleAlert size={16} aria-hidden="true" />
    </span>}</EventTooltip>;
}

export function WrongMarkDialog({eventID, attachmentID, challengeID, name, onClose}: {eventID: string; attachmentID: string; challengeID: string; name: string; onClose: () => void}) {
    const t = useT();
    const client = useQueryClient();
    const [comment, setComment] = useState("");
    const [error, setError] = useState("");
    const [failed, setFailed] = useState("");
    const [busy, setBusy] = useState(false);
    async function submit(event: FormEvent) {
        event.preventDefault();
        if (busy) return;
        if (!comment.trim()) {setError(t("manage.challenges.task.wrong.required")); return;}
        setBusy(true);
        setFailed("");
        try {
            const mark = await markTaskWrong(eventID, attachmentID, challengeID, comment.trim());
            await client.cancelQueries({queryKey: marksKey(eventID)});
            client.setQueryData<TaskWrongMark[]>(marksKey(eventID), list => [...(list ?? []).filter(item => item.ChallengeID !== challengeID), mark]);
            toast.success(t("manage.challenges.task.wrong.done"));
            onClose();
        } catch {
            setFailed(t("manage.challenges.task.wrong.markFailed"));
            setBusy(false);
        }
    }
    return <DialogModal open onClose={() => {if (!busy) onClose();}} title={t("manage.challenges.task.wrong.title")} description={name}
        footer={<>
            <button type="button" className="ib-btn" disabled={busy} onClick={onClose}>{t("common.cancel")}</button>
            <EventButton type="submit" form="task-wrong" className="ib-btn ib-btn--primary" busy={busy} busyLabel={t("common.busy.saving")}>{t("manage.challenges.task.wrong.confirm")}</EventButton>
        </>}>
        {failed && <p className="ib-form__error" role="alert">{failed}</p>}
        <form method="post" id="task-wrong" className="event-task-wrong" onSubmit={event => void submit(event)} noValidate>
            <p className="event-task__note">{t("manage.challenges.task.wrong.note")}</p>
            <div className={`ib-field${error ? " is-invalid" : ""}`}>
                <label className="ib-field__label" htmlFor="task-wrong-comment">{t("manage.challenges.task.wrong.comment")}</label>
                <textarea id="task-wrong-comment" className="ib-input" rows={3} maxLength={TASK_MARK_COMMENT_MAX} value={comment} autoFocus
                    aria-invalid={!!error} aria-describedby={error ? "task-wrong-error" : undefined} onChange={change => {setComment(change.target.value); setError("");}} />
                {error && <p className="ib-field__error" id="task-wrong-error" role="alert">{error}</p>}
            </div>
        </form>
    </DialogModal>;
}

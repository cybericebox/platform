"use client";

import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {useT} from "@/i18n/useT";
import {eventStarted} from "../useLiveSchedule";

// Whether people are at the tasks now: closing them then is asked about first; before the start and after the end it is not.
export const eventRunning = (event: {Status?: number; FinishTime?: string | null}, now = Date.now()) => eventStarted(event) && !(event.FinishTime && Date.parse(event.FinishTime) <= now);

export function TasksClosingConfirm({open, reason, onCancel, onConfirm}: {open: boolean; /** What the participants will be asked for. */ reason: "consent" | "form"; onCancel: () => void; onConfirm: () => void}) {
    const t = useT();
    return <ConfirmDialog open={open} onCancel={onCancel} onConfirm={onConfirm} title={t(`manage.tasksClosing.${reason}.title`)} description={t(`manage.tasksClosing.${reason}.text`)} confirmLabel={t("manage.tasksClosing.confirm")} busyLabel={t("common.busy.saving")} />;
}

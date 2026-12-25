"use client";

import { useT } from "@/i18n/useT"
import type {ManageLifecycle} from "@/api/manage";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";

// Once the event has started a change of points recomputes every team's result: it is asked once before the save.
export const recomputesResults = (lifecycle: Pick<ManageLifecycle, "Status">) =>
    lifecycle.Status === "started" || lifecycle.Status === "finished" || lifecycle.Status === "withdrawn";

export function ScoringChangeConfirm({open, onCancel, onConfirm}: {open: boolean; onCancel: () => void; onConfirm: () => void}) {
    const t = useT()
    return <ConfirmDialog open={open} onCancel={onCancel} onConfirm={onConfirm} title={t("manage.challenges.scoring.recompute.title")}
        description={t("manage.challenges.scoring.recompute.text")} confirmLabel={t("manage.challenges.scoring.recompute.confirm")} busyLabel={t("common.busy.saving")} />;
}

"use client";

import {savedToast} from "@/components/ui/feedback";
import { useT } from "@/i18n/useT"
import {useRef, useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getEventHints, setEventHints, type HintsSwitch as Hints} from "@/api/manageChallenges";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {toastFailure} from "@/components/ui/toastApiError";
import {t} from "@/i18n/t";
import {hintsSwitchKey} from "./taskFlagKeys";

function label({WithHints, Enabled}: Hints): string {
    if (Enabled === 0) return t("manage.exercises.hints.off");
    if (Enabled === WithHints) return t("manage.exercises.hints.on");
    return t("manage.exercises.hints.partial", {count: Enabled, total: WithHints});
}

/** The one switch of hints for every task that has them; a single task can still be switched on its own. */
export function HintsSwitch({eventID, running, canManage, onSwitched}: {eventID: string; running: boolean; canManage: boolean; onSwitched: () => unknown}) {
    const t = useT()
    const queryClient = useQueryClient();
    const key = hintsSwitchKey(eventID);
    const hints = useQuery({queryKey: key, queryFn: () => getEventHints(eventID), refetchOnWindowFocus: false});
    // While the event runs the change is confirmed first: participants see it at once.
    const [asking, setAsking] = useState<boolean | null>(null);
    const queue = useRef<Promise<void>>(Promise.resolve());
    const waiting = useRef(0);

    function apply(enabled: boolean) {
        queryClient.setQueryData<Hints>(key, current => current && {...current, Enabled: enabled ? current.WithHints : 0});
        waiting.current += 1;
        queue.current = queue.current.then(async () => {
            try {
                const saved = await setEventHints(eventID, enabled);
                savedToast(t, "saved.hints");
                waiting.current -= 1;
                if (!waiting.current) {
                    queryClient.setQueryData<Hints>(key, saved);
                    await onSwitched();
                }
            } catch (error) {
                waiting.current -= 1;
                await queryClient.invalidateQueries({queryKey: key});
                toastFailure(error, t("manage.exercises.hints.failed"));
            }
        });
    }

    const data = hints.data;
    // No task has hints: there is nothing to switch.
    if (!data || data.WithHints === 0) return null;
    return <>
        <div className="event-hints-bar">
            <EventSwitch className="event-manage-form__switch event-hints-switch" checked={data.Enabled === data.WithHints} disabled={!canManage}
                onCheckedChange={enabled => running ? setAsking(enabled) : apply(enabled)} label={label(data)} />
        </div>
        <ConfirmDialog open={asking !== null} onCancel={() => setAsking(null)}
            title={t(asking ? "manage.exercises.hints.enableTitle" : "manage.exercises.hints.disableTitle")}
            description={t(asking ? "manage.exercises.hints.enableDescription" : "manage.exercises.hints.disableDescription")}
            confirmLabel={t(asking ? "manage.exercises.hints.enable" : "manage.exercises.hints.disable")} busyLabel={t("common.busy.updating")}
            onConfirm={() => {apply(!!asking); setAsking(null);}} />
    </>;
}

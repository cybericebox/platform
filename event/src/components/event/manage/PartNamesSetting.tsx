"use client";

import {savedToast} from "@/components/ui/feedback";
import { useT } from "@/i18n/useT"
import {useRef} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getManageConfig, manageConfigInput, putManageConfig, type ManageConfig} from "@/api/manage";
import {isVersionConflict} from "@/api/versionConflict";
import {toastFailure} from "@/components/ui/toastApiError";
import {EventSwitch} from "@/components/ui/EventSwitch";

// Whether parts are named before they open. Saved at once: the switch shows the choice before the server answers,
// saves go one after another, and a failed one brings the saved state back.
export function PartNamesSetting({eventID, disabled}: {eventID: string; disabled: boolean}) {
    const t = useT()
    const queryClient = useQueryClient();
    const queue = useRef<Promise<void>>(Promise.resolve());
    const version = useRef(0);
    const key = ["event-management-config", eventID];
    const config = useQuery({queryKey: key, queryFn: () => getManageConfig(eventID), refetchInterval: false, refetchOnWindowFocus: false});
    if (!config.data) return null;

    function choose(shown: boolean) {
        const current = queryClient.getQueryData<ManageConfig>(key);
        if (!current) return;
        const mine = ++version.current;
        queryClient.setQueryData<ManageConfig>(key, {...current, ShowPartNamesBeforeOpen: shown});
        queue.current = queue.current.then(async () => {
            try {
                const latest = queryClient.getQueryData<ManageConfig>(key) ?? current;
                const saved = await putManageConfig(eventID, {...manageConfigInput(latest), ShowPartNamesBeforeOpen: shown});
                savedToast(t, "saved.partNames");
                if (mine === version.current) queryClient.setQueryData<ManageConfig>(key, saved);
            } catch (failure) {
                await queryClient.invalidateQueries({queryKey: key, exact: true});
                toastFailure(failure, t(isVersionConflict(failure) ? "manage.settingsConflict" : "manage.stages.partNames.saveFailed"));
            }
        });
    }

    return <div className="event-manage-field">
        <EventSwitch className="event-manage-form__switch" checked={config.data.ShowPartNamesBeforeOpen ?? false} disabled={disabled} onCheckedChange={choose} label={t("manage.stages.partNames.label")} />
    </div>;
}

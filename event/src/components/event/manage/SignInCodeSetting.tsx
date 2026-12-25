"use client";

import { useT } from "@/i18n/useT"
import {useRef} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getManageSignInCode, putManageSignInCode} from "@/api/entryCode";
import {toastFailure} from "@/components/ui/toastApiError";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {useManager} from "@/components/event/manage/ManagerShell";

export const signInCodeSettingKey = (eventID: string) => ["event-management-sign-in-code", eventID] as const;

// «Вхід за кодом»: saved at once, one save after another.
export function SignInCodeSetting() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const key = signInCodeSettingKey(eventID);
    const queryClient = useQueryClient();
    const chain = useRef<Promise<void>>(Promise.resolve());
    const queued = useRef(0);
    const setting = useQuery({queryKey: key, queryFn: () => getManageSignInCode(eventID), refetchOnWindowFocus: false});

    function change(enabled: boolean) {
        void queryClient.cancelQueries({queryKey: key});
        queryClient.setQueryData(key, enabled);
        queued.current++;
        chain.current = chain.current.then(async () => {
            try {
                await putManageSignInCode(eventID, enabled);
                queued.current--;
            } catch (failure) {
                queued.current--;
                toastFailure(failure, t("manage.signInCode.saveFailed"));
                if (queued.current === 0) await queryClient.refetchQueries({queryKey: key});
            }
        });
    }

    return <section className="event-manage-section event-manage-signin-code">
        {setting.isPending ? <EventLoading event={event} compact />
            : setting.data === undefined ? <EventLoadError message={t("manage.signInCode.loadFailed")} error={setting.error} onRetry={() => void setting.refetch()} compact />
            : <div className="event-manage-field">
                <EventSwitch checked={setting.data} disabled={!canManage} onCheckedChange={change} label={t("manage.signInCode.label")} />
                <small>{t("manage.signInCode.help")}</small>
            </div>}
    </section>;
}

"use client";

import {savedToast} from "@/components/ui/feedback";
import {useRef} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {getPreviewSettings, previewSettingsKey, savePreviewSettings, type PreviewSelection, type PreviewSettings} from "@/api/managePreviewSettings";
import {toastFailure} from "@/components/ui/toastApiError";
import {useT} from "@/i18n/useT";

/** One module of the demonstration: the saved choice and what the server says about it. */
export type DemoModule = {
    id: string; name: string; selection: PreviewSelection;
    exerciseID: string | null; infrastructure: boolean; own: boolean;
    /** The event has this module as its task too. */
    inEvent: boolean;
    variants: NonNullable<PreviewSelection["Variants"]>;
    /** null: just added, the server has not said yet. */
    tasks: NonNullable<PreviewSelection["Tasks"]> | null;
};

const moduleOf = (selection: PreviewSelection): DemoModule => ({
    id: selection.ExerciseVersionID, name: selection.Name || selection.ExerciseVersionID, selection,
    exerciseID: selection.ExerciseID ?? null, infrastructure: !!selection.Infrastructure, own: !!selection.Own, inEvent: !!selection.InEvent,
    variants: selection.Variants ?? [], tasks: selection.Tasks ?? null,
});

/** The demonstration set of the event. A change shows at once; the writes go one after another. */
export function useDemoModules(eventID: string) {
    const t = useT();
    const client = useQueryClient();
    const key = previewSettingsKey(eventID);
    const settings = useQuery({queryKey: key, queryFn: () => getPreviewSettings(eventID), refetchOnWindowFocus: false});
    const modules = (settings.data?.Selections ?? []).map(moduleOf);

    const queue = useRef(Promise.resolve());
    const newest = useRef(0);
    function save(next: (current: PreviewSelection[]) => PreviewSelection[]) {
        const current = client.getQueryData<PreviewSettings>(key);
        if (!current) return Promise.resolve();
        const wanted = {...current, Selections: next(current.Selections)};
        const mine = ++newest.current;
        void client.cancelQueries({queryKey: key});
        client.setQueryData<PreviewSettings>(key, wanted);
        queue.current = queue.current.then(async () => {
            try {
                const saved = await savePreviewSettings(eventID, wanted);
                savedToast(t, "saved.demo");
                if (mine === newest.current) client.setQueryData(key, saved);
            } catch (failure) {
                if (mine !== newest.current) return;
                await client.invalidateQueries({queryKey: key, exact: true});
                toastFailure(failure, t("manage.previewSettings.saveFailed"));
            }
        });
        return queue.current;
    }

    return {settings, modules, save};
}

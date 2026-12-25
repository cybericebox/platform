"use client";

import { useT } from "@/i18n/useT"
import {useRef} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {toastFailure} from "@/components/ui/toastApiError";
import {putResultsSettings, resultsSettingsInput, VISIBILITY_KEYS, type ResultsSettings, type ResultsVisibility} from "@/api/manageResults";
import {isVersionConflict} from "@/api/versionConflict";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {t} from "@/i18n/t";

type Choice = {key: Exclude<keyof ResultsVisibility, "ShowOwnPoints">; label: string; options: {value: string; label: string}[]};

const choices = (): Choice[] => [
    {key: "SolvesVisibility", label: t("manage.results.see.solves"), options: [
        {value: "names", label: t("manage.results.see.solves.names")}, {value: "count", label: t("manage.results.see.solves.count")}, {value: "hidden", label: t("manage.results.see.solves.hidden")},
    ]},
    {key: "ResultsDetail", label: t("manage.results.see.table"), options: [
        {value: "full", label: t("manage.results.see.table.full")}, {value: "totals", label: t("manage.results.see.table.totals")},
    ]},
    {key: "TeamDetail", label: t("manage.results.see.team"), options: [
        {value: "minimal", label: t("manage.results.see.team.minimal")}, {value: "normal", label: t("manage.results.see.team.normal")}, {value: "full", label: t("manage.results.see.team.full")},
    ]},
];

// What participants see of the results and of their own work. A choice is saved at once (the server applies it at once): the
// cache shows it before the server answers, the saves go one after another, and no control waits for a save. A failed save
// brings the saved state back and says so.
export function ResultsVisibilityChoices({eventID, settings, disabled}: {eventID: string; settings: ResultsSettings; disabled: boolean}) {
    const t = useT()
    const queryClient = useQueryClient();
    const queue = useRef<Promise<void>>(Promise.resolve());
    const version = useRef(0);
    const key = ["event-management-results-settings", eventID];

    function choose(patch: Partial<ResultsVisibility>) {
        if (disabled) return;
        const current = queryClient.getQueryData<ResultsSettings>(key);
        if (!current) return;
        const mine = ++version.current;
        queryClient.setQueryData<ResultsSettings>(key, {...current, ...patch});
        queue.current = queue.current.then(async () => {
            try {
                // Only what was chosen goes with the fields the server requires: what is left out keeps its saved value.
                const saved = await putResultsSettings(eventID, {...resultsSettingsInput(queryClient.getQueryData<ResultsSettings>(key) ?? current), ...patch});
                const shown = queryClient.getQueryData<ResultsSettings>(key);
                if (mine === version.current && shown && VISIBILITY_KEYS.some(name => shown[name] !== saved[name])) queryClient.setQueryData<ResultsSettings>(key, {...shown, ...Object.fromEntries(VISIBILITY_KEYS.map(name => [name, saved[name]]))});
            } catch (failure) {
                await queryClient.invalidateQueries({queryKey: key, exact: true});
                toastFailure(failure, t(isVersionConflict(failure) ? "manage.settingsConflict" : "manage.results.see.saveFailed"));
            }
        });
    }

    return <section className="event-manage-section" aria-labelledby="results-see-title">
        <div className="event-manage-section__head"><h2 id="results-see-title">{t("manage.results.see.title")}</h2></div>
        <div className="event-manage-fields-two">
            {choices().map(choice => <div className="event-manage-field" key={choice.key}>
                <span id={"results-see-" + choice.key}>{choice.label}</span>
                <div className="ib-seg ib-seg--sm" role="group" aria-labelledby={"results-see-" + choice.key}>
                    {choice.options.map(option => <button key={option.value} type="button" disabled={disabled} aria-pressed={settings[choice.key] === option.value} onClick={() => choose({[choice.key]: option.value} as Partial<ResultsVisibility>)}>{option.label}</button>)}
                </div>
            </div>)}
            <div className="event-manage-field">
                <EventSwitch className="event-manage-form__switch" checked={settings.ShowOwnPoints} disabled={disabled} onCheckedChange={checked => choose({ShowOwnPoints: checked})} label={t("manage.results.see.own")} />
            </div>
        </div>
    </section>;
}

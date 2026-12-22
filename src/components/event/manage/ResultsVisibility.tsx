"use client";

import {useRef} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {toastFailure} from "@/components/ui/toastApiError";
import {putResultsSettings, resultsSettingsInput, VISIBILITY_KEYS, type ResultsSettings, type ResultsVisibility} from "@/api/manageResults";
import {ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {t} from "@/i18n/t";

type Question = {
    key: keyof ResultsVisibility; label: string; help: string;
    choices: {value: string; label: string; note: string}[];
};

const questions = (): Question[] => [
    {key: "SolvesVisibility", label: t("manage.results.see.solves"), help: t("manage.results.see.solvesHelp"), choices: [
        {value: "names", label: t("manage.results.see.solves.names"), note: t("manage.results.see.solves.namesNote")},
        {value: "count", label: t("manage.results.see.solves.count"), note: t("manage.results.see.solves.countNote")},
        {value: "hidden", label: t("manage.results.see.solves.hidden"), note: t("manage.results.see.solves.hiddenNote")},
    ]},
    {key: "ResultsDetail", label: t("manage.results.see.table"), help: t("manage.results.see.tableHelp"), choices: [
        {value: "full", label: t("manage.results.see.table.full"), note: t("manage.results.see.table.fullNote")},
        {value: "totals", label: t("manage.results.see.table.totals"), note: t("manage.results.see.table.totalsNote")},
    ]},
    {key: "ShowOwnPoints", label: t("manage.results.see.own"), help: t("manage.results.see.ownHelp"), choices: [
        {value: "yes", label: t("manage.results.see.own.yes"), note: t("manage.results.see.own.yesNote")},
        {value: "no", label: t("manage.results.see.own.no"), note: t("manage.results.see.own.noNote")},
    ]},
    {key: "TeamDetail", label: t("manage.results.see.team"), help: t("manage.results.see.teamHelp"), choices: [
        {value: "minimal", label: t("manage.results.see.team.minimal"), note: t("manage.results.see.team.minimalNote")},
        {value: "normal", label: t("manage.results.see.team.normal"), note: t("manage.results.see.team.normalNote")},
        {value: "full", label: t("manage.results.see.team.full"), note: t("manage.results.see.team.fullNote")},
    ]},
];

const chosen = (settings: ResultsSettings, key: keyof ResultsVisibility) => key === "ShowOwnPoints" ? (settings.ShowOwnPoints ? "yes" : "no") : String(settings[key]);
const patchOf = (key: keyof ResultsVisibility, value: string): Partial<ResultsVisibility> => key === "ShowOwnPoints" ? {ShowOwnPoints: value === "yes"} : {[key]: value} as Partial<ResultsVisibility>;

// What participants see of the results and of their own work, as short questions with the answers to choose. A choice is
// saved at once (the server applies it at once): the cache shows it before the server answers, the saves go one after
// another, and no control waits for a save. A failed save brings the saved state back and says so.
export function ResultsVisibilityChoices({eventID, settings, disabled}: {eventID: string; settings: ResultsSettings; disabled: boolean}) {
    const queryClient = useQueryClient();
    const queue = useRef<Promise<void>>(Promise.resolve());
    const version = useRef(0);
    const latest = useRef<Partial<ResultsVisibility>>({});
    const key = ["event-management-results-settings", eventID];

    function choose(field: keyof ResultsVisibility, value: string) {
        if (disabled) return;
        const current = queryClient.getQueryData<ResultsSettings>(key);
        if (!current) return;
        const patch = patchOf(field, value);
        const mine = ++version.current;
        latest.current = {...latest.current, ...patch};
        queryClient.setQueryData<ResultsSettings>(key, {...current, ...patch});
        queue.current = queue.current.then(async () => {
            try {
                // Only what was chosen goes with the fields the server requires: what is left out keeps its saved value.
                const saved = await putResultsSettings(eventID, {...resultsSettingsInput(queryClient.getQueryData<ResultsSettings>(key) ?? current), ...patch} as never);
                const shown = queryClient.getQueryData<ResultsSettings>(key);
                if (mine === version.current && shown && VISIBILITY_KEYS.some(name => shown[name] !== saved[name])) queryClient.setQueryData<ResultsSettings>(key, {...shown, ...Object.fromEntries(VISIBILITY_KEYS.map(name => [name, saved[name]]))});
            } catch (failure) {
                await queryClient.invalidateQueries({queryKey: key, exact: true});
                toastFailure(failure, t("manage.results.see.saveFailed"));
            }
        });
    }

    return <section className="event-manage-section" aria-labelledby="results-see-title">
        <div className="event-manage-section__head"><h2 id="results-see-title">{t("manage.results.see.title")}</h2><p>{t("manage.results.see.subtitle")}</p></div>
        {questions().map(question => <fieldset className="event-manage-field" key={question.key} disabled={disabled}>
            <legend className="event-manage-visually-hidden">{question.label}</legend>
            <ManageFieldLabel title={question.label} help={question.help} />
            <div className="event-manage-choice-group">{question.choices.map(choice => <label key={choice.value}>
                <input type="radio" name={"results-see-" + question.key} value={choice.value} checked={chosen(settings, question.key) === choice.value} onChange={() => choose(question.key, choice.value)} />
                <span><strong>{choice.label}</strong><small>{choice.note}</small></span>
            </label>)}</div>
        </fieldset>)}
    </section>;
}

"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useId, useState} from "react";
import {ApiErrorCode, apiErrorText, errorDetailCode} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import {previewStageTeams, type ManageStage, type RatingPreview} from "@/api/manageStages";
import {EventButton} from "@/components/ui/EventButton";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {EventNumberInput} from "@/components/ui/EventNumberInput";
import {EventSelect} from "@/components/ui/EventSelect";

type Rule = "top" | "min";

// Who goes on from the rating: the first N places, or everybody from a minimal rating, of the whole event or of a part. The
// list is shown first; the teams equal at the border are named and can be added by hand.
export function StageRatingPick({eventID, stage, parts, busy, onApply}: {eventID: string; stage: ManageStage; parts: ManageStage[]; busy: boolean; onApply: (teamIDs: string[]) => void}) {
    const t = useT()
    const id = useId();
    const [from, setFrom] = useState("event");
    const [rule, setRule] = useState<Rule>("top");
    const [value, setValue] = useState("");
    const [fieldError, setFieldError] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [preview, setPreview] = useState<RatingPreview | null>(null);
    const [ticked, setTicked] = useState<string[]>([]);
    const sources = [{value: "event", label: t("manage.stages.rating.event")}, ...parts.filter(item => item.ID !== stage.ID).map(item => ({value: item.ID, label: item.Name}))];

    function change(update: () => void) {update(); setPreview(null); setTicked([]); setFieldError(""); setError("");}

    async function show() {
        const number = value === "" ? Number.NaN : Number(value);
        if (rule === "top" ? !Number.isInteger(number) || number < 1 : !Number.isFinite(number) || number < 0 || number > 100) {
            setFieldError(t(rule === "top" ? "manage.stages.rating.topInvalid" : "manage.stages.rating.minInvalid"));
            return;
        }
        setLoading(true); setFieldError(""); setError("");
        try {
            const answer = await previewStageTeams(eventID, stage.ID, rule === "top" ? {from, top: number} : {from, minRating: number});
            setPreview(answer); setTicked([]);
        } catch (failure) {
            setPreview(null);
            if (failure instanceof ManageApiError && errorDetailCode(failure.code) === ApiErrorCode.RatingPreviewInvalid) setFieldError(t("manage.stages.rating.ruleInvalid"));
            else setError(apiErrorText(failure, t("manage.stages.rating.failed")));
        } finally {setLoading(false);}
    }

    const chosen = preview ? [...preview.Teams.map(team => team.TeamID), ...ticked] : [];
    const inputID = `${id}-value`;
    return <fieldset className="event-stage__rating" aria-label={t("manage.stages.rating.title")}>
        <div className="event-stage__copy">
            <EventSelect value={from} options={sources} onValueChange={next => change(() => setFrom(next))} ariaLabel={t("manage.stages.rating.from")} />
            <div className="ib-seg" role="group" aria-label={t("manage.stages.rating.rule")}>
                <button type="button" aria-pressed={rule === "top"} onClick={() => change(() => {setRule("top"); setValue("");})}>{t("manage.stages.rating.top")}</button>
                <button type="button" aria-pressed={rule === "min"} onClick={() => change(() => {setRule("min"); setValue("");})}>{t("manage.stages.rating.min")}</button>
            </div>
            <EventNumberInput id={inputID} value={value} decimal={rule === "min"} className="event-manage-input event-stage__rating-value" aria-label={t(rule === "top" ? "manage.stages.rating.topLabel" : "manage.stages.rating.minLabel")}
                aria-invalid={!!fieldError || undefined} aria-describedby={fieldError ? `${inputID}-error` : undefined}
                onChange={next => change(() => setValue(next))} onKeyDown={event => {if (event.key === "Enter") {event.preventDefault(); void show();}}} />
            <EventButton className="ib-btn" type="button" busy={loading} busyLabel={t("manage.stages.rating.loading")} onClick={() => void show()}>{t("manage.stages.rating.show")}</EventButton>
        </div>
        {fieldError && <p id={`${inputID}-error`} className="event-manage-validation" role="alert">{fieldError}</p>}
        {error && <p className="event-manage-validation" role="alert">{error}</p>}
        {preview && <div className="event-stage__rating-list">
            {preview.ResultsFrozen && <p className="event-stage__lead">{t("manage.stages.rating.frozen")}</p>}
            {preview.Teams.length === 0 ? <p className="event-stage__lead">{t("manage.stages.rating.nobody")}</p>
                : <ol aria-label={t("manage.stages.rating.list")}>{preview.Teams.map(team => <li key={team.TeamID}><span>{team.Place}</span><span>{team.Name}</span><b>{team.Rating.toLocaleString(getLocale(), {minimumFractionDigits: 1, maximumFractionDigits: 1})}</b></li>)}</ol>}
            {preview.TiedAtBoundary.length > 0 && <>
                <p className="event-stage__lead">{t("manage.stages.rating.tied")}</p>
                <ul className="event-stage__team-list" aria-label={t("manage.stages.rating.tied")}>{preview.TiedAtBoundary.map(team => <li key={team.TeamID}>
                    <EventCheckbox checked={ticked.includes(team.TeamID)} onCheckedChange={on => setTicked(items => on ? [...items, team.TeamID] : items.filter(item => item !== team.TeamID))}
                        label={`${team.Place}. ${team.Name} · ${team.Rating.toLocaleString(getLocale(), {minimumFractionDigits: 1, maximumFractionDigits: 1})}`} />
                </li>)}</ul>
            </>}
            <EventButton className="ib-btn" type="button" disabled={chosen.length === 0} busy={busy} busyLabel={t("common.busy.saving")} onClick={() => onApply(chosen)}>{t("manage.stages.rating.apply", {count: chosen.length})}</EventButton>
        </div>}
    </fieldset>;
}

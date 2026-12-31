"use client";

import {PlainNumberField} from "@ui/controls/number-field"
import {CancelChanges} from "@ui/page/CancelChanges";
import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useState, type FormEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {toastConflict, toastFailure} from "@/components/ui/toastApiError";
import {Info} from "lucide-react";
import {getResultsSettings, putResultsSettings, ResultsNotSavedError, resultsSettingsInput, type ResultsSettings, type ResultsSettingsInput, type ResultsVisibility} from "@/api/manageResults";
import {isVersionConflict} from "@/api/versionConflict";
import {ManageApiError} from "@/api/manage";
import {bannerLevels, BANNER_TEXT_MAX} from "@/api/manageBanners";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageFieldHelp, ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventSelect} from "@/components/ui/EventSelect";
import {freezeLine, freezeStart} from "@/components/event/manage/freezeLine";
import {EventDateTimePicker} from "@/components/ui/EventDateTimePicker";
import {localDateTime} from "@/components/event/manage/stagesModel";
import {EventButton} from "@/components/ui/EventButton";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {Seg} from "@/components/event/manage/Seg";
import {ChoiceTiles} from "@/components/event/manage/ChoiceTiles";
import {DialogModal} from "@/components/event/DialogModal";
import {EveryonePicture, MembersPicture, StaffOnlyPicture} from "@ui/format-pictures/FormatPictures";
import {PageAction, PageName} from "@/components/event/manage/PageLine";
import {FormCard, FormPage} from "@ui/page/FormPage";
import "@/components/event/manage/results.css";

function inRange(value: number, min: number, max: number) {
    return Number.isInteger(value) && value >= min && value <= max;
}

// A year; the server holds the same.
const MAX_FREEZE_MINUTES = 527040;

type Form = ResultsSettingsInput & ResultsVisibility;

function formOf(settings: ResultsSettings): Form {
    const {SolvesVisibility, ShowOwnPoints, ResultsDetail, ShowLastAnswer} = settings;
    return {...resultsSettingsInput(settings), SolvesVisibility, ShowOwnPoints, ResultsDetail, ShowLastAnswer};
}

// A draft is only what differs from the saved form: a field another save changed, or one the form no longer has, is
// never taken for an edit, and a value put back leaves nothing unsaved.
function changedFields(saved: Form, draft: Partial<Form>): Partial<Form> {
    return Object.fromEntries((Object.keys(saved) as (keyof Form)[])
        .filter(key => key in draft && draft[key] !== undefined && draft[key] !== saved[key])
        .map(key => [key, draft[key]]));
}

// “Visibility”: who sees the ranking, what a participant learns about solves and their own answers, and the freeze
// before the final. The other saved results settings go back to the server untouched.
export default function ResultsSettingsPage() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const settingsQuery = useQuery({queryKey: ["event-management-results-settings", eventID], queryFn: () => getResultsSettings(eventID), refetchOnWindowFocus: false});
    const [edit, setEdit] = useSessionDraftState<{eventID: string; value: Partial<Form>} | null>("results", null);
    const [saving, setSaving] = useState(false);
    const [banner, setBanner] = useState(false);
    // The server refused the freeze start: said beside it until the person changes it.
    const [refused, setRefused] = useState(false);
    const settings = settingsQuery.data;
    const saved = settings ? formOf(settings) : null;
    // While a save is on its way the page stands on what was sent: a choice made meanwhile is measured against it.
    const [sent, setSent] = useState<Form | null>(null);
    const base = sent ?? saved;
    const patch = base && edit?.eventID === eventID ? changedFields(base, edit.value) : {};
    const value = base ? {...base, ...patch} : null;
    const bannerTextError = [...(value?.FreezeBannerText ?? "").trim()].length > BANNER_TEXT_MAX ? t("manage.results.settings.freezeBannerTextTooLong", {max: BANNER_TEXT_MAX}) : "";
    const dirty = Object.keys(patch).length > 0;
    useDraftDirty("results", saved ? !!sent || dirty : undefined);
    // A freeze never starts before the event does. A saved value longer than a shortened event stays valid.
    const maxFreeze = event.StartTime && event.FinishTime ? Math.max(1, Math.floor((Date.parse(event.FinishTime) - Date.parse(event.StartTime)) / 60000)) : MAX_FREEZE_MINUTES;
    // Without a finish there is nothing to count back from.
    const startMode = event.FinishTime ? value?.FreezeStartMode ?? "before_finish" : "at_time";
    const minutesFit = !!value && (inRange(value.FreezeMinutes, 1, maxFreeze) || value.FreezeMinutes === saved?.FreezeMinutes);
    const moment = value?.FreezeAt ? Date.parse(value.FreezeAt) : NaN;
    const momentError = startMode !== "at_time" ? ""
        : !value?.FreezeAt ? t("manage.results.settings.startRequired")
        : value.FreezeAt !== saved?.FreezeAt && (event.StartTime && moment < Date.parse(event.StartTime) || event.FinishTime && moment >= Date.parse(event.FinishTime)) ? t("manage.results.settings.startOutside") : "";
    const startError = !value?.FreezeEnabled ? "" : startMode === "at_time" ? momentError || (refused ? t("manage.results.settings.startOutside") : "")
        : !minutesFit || refused ? t("manage.results.settings.startRange") : "";
    const valid = !!value && !bannerTextError && !startError;
    const disabled = !canManage;

    function change(next: Partial<Form>) {
        if (!saved) return;
        if ("FreezeStartMode" in next || "FreezeAt" in next || "FreezeMinutes" in next) setRefused(false);
        const touched = {...(edit?.eventID === eventID ? edit.value : {}), ...next};
        // During a save every touched field is kept: what was sent may still be refused.
        const kept = sent ? touched : changedFields(saved, touched);
        setEdit(Object.keys(kept).length ? {eventID, value: kept} : null);
    }

    async function save(submitEvent: FormEvent<HTMLFormElement>) {
        submitEvent.preventDefault();
        if (!value || !canManage || saving || !dirty || !valid) return;
        setSaving(true);
        setSent(value);
        try {
            // A switched-off freeze keeps its stored mode: an event without a finish must not rewrite it on an unrelated save.
            const FreezeStartMode = value.FreezeEnabled ? startMode : saved?.FreezeStartMode ?? startMode;
            // The server keeps the moment when the freeze counts from the finish: an emptied field is not sent over it.
            const FreezeAt = FreezeStartMode === "at_time" ? value.FreezeAt : saved?.FreezeAt ?? null;
            const updated = await putResultsSettings(eventID, {...value, FreezeStartMode, FreezeAt, FreezeBannerText: value.FreezeBannerText.trim()});
            queryClient.setQueryData(["event-management-results-settings", eventID], updated);
            // These settings live in the config.
            void queryClient.invalidateQueries({queryKey: ["event-management-config", eventID]});
            setEdit(current => current === edit ? null : current);
            toast.success(t("manage.results.settings.saved"));
        } catch (failure) {
            if (failure instanceof ManageApiError && ["FreezeAt", "FreezeStartMode"].includes(String(failure.context?.field))) setRefused(true);
            else if (isVersionConflict(failure)) toastConflict(t("manage.settingsConflict"), () => {setEdit(null); void settingsQuery.refetch();});
            // The draft stays: what the server did not keep still reads as unsaved.
            else if (failure instanceof ResultsNotSavedError) {toast.error(t("manage.results.settings.notSaved")); void settingsQuery.refetch();}
            else toastFailure(failure, t("manage.results.settings.saveFailed"));
        }
        finally {setSaving(false); setSent(null);}
    }

    if (settingsQuery.isPending) return <EventLoading event={event} />;
    if (settingsQuery.isError || !value) return <EventLoadError message={t("manage.results.settings.loadFailed")} error={settingsQuery.error} onRetry={() => {void settingsQuery.refetch();}} />;

    const teamMode = event.Participation === 1;
    const start = value.FreezeEnabled && !startError ? freezeStart({...value, FreezeStartMode: startMode}, event.FinishTime) : null;
    // A choice of a few under its name, with what each of them shows behind «?».
    const choice = <T extends string>(label: string, help: string, current: T, options: {value: T; label: string; disabled?: boolean}[], onChange: (next: T) => void) =>
        <div className="event-manage-field">
            <ManageFieldLabel title={label} help={help} />
            <Seg label={label} value={current} disabled={disabled} onChange={onChange} options={options} />
        </div>;
    const lastAnswerLabel = t(teamMode ? "manage.results.see.lastAnswer" : "manage.results.see.lastAnswerSolo");

    const hours = Math.floor(value.FreezeMinutes / 60);
    const minutes = value.FreezeMinutes % 60;
    const part = (label: string, current: number, max: number | undefined, onChange: (next: number) => void) =>
        <label className="event-manage-field">
            <span>{label}</span>
            <PlainNumberField className="event-manage-input event-vis__number" min={0} max={max} value={current} disabled={disabled} aria-invalid={!!startError || undefined} aria-describedby={startError ? "results-start-error" : undefined} onChange={event => onChange(Math.max(0, Math.floor(Number(event.target.value) || 0)))} />
        </label>;
    const freeze = <section className="ib-form-card event-vis__card" aria-label={t("manage.results.settings.freeze")}>
        <div className="event-vis__head">
            <h2>{t("manage.results.settings.freeze")}</h2>
            <ManageFieldHelp title={t("manage.results.settings.freeze")} help={t("manage.results.help.freeze")} />
            <EventSwitch className="event-vis__head-switch" checked={value.FreezeEnabled} disabled={disabled} onCheckedChange={checked => change({FreezeEnabled: checked})} ariaLabel={t("manage.results.settings.freezeEnabled")} />
        </div>
        {value.FreezeEnabled && <div className="event-vis__columns">
            <div className="event-vis__column">
                {choice(t("manage.results.settings.start"), t("manage.results.help.start"), startMode, [{value: "before_finish", label: t("manage.results.settings.startBefore"), disabled: !event.FinishTime}, {value: "at_time", label: t("manage.results.settings.startAt")}], next => change({FreezeStartMode: next}))}
                {startMode === "before_finish" ? <div className="event-vis__row">
                    {part(t("manage.results.settings.startHours"), hours, undefined, next => change({FreezeMinutes: next * 60 + minutes}))}
                    {part(t("manage.results.settings.startMinutes"), minutes, 59, next => change({FreezeMinutes: hours * 60 + next}))}
                </div> : <div className="event-manage-field event-vis__moment" role="group" aria-label={t("manage.results.settings.startMoment")}>
                    <span>{t("manage.results.settings.startMoment")}</span>
                    <EventDateTimePicker ariaLabel={t("manage.results.settings.startMoment")} value={localDateTime(value.FreezeAt)} disabled={disabled} min={event.StartTime ? localDateTime(event.StartTime) : undefined} max={event.FinishTime ? localDateTime(event.FinishTime) : undefined} aria-invalid={!!startError || undefined} aria-describedby={startError ? "results-start-error" : undefined} onChange={next => change({FreezeAt: next ? new Date(next).toISOString() : null})} />
                </div>}
                {startError && <p id="results-start-error" className="event-manage-validation" role="alert">{startError}</p>}
                {start && !!freezeLine(t, start, event.FinishTime, value.FreezeEndMode === "at_finish") && <p className="event-vis__line" role="status">{freezeLine(t, start, event.FinishTime, value.FreezeEndMode === "at_finish")}</p>}
            </div>
            <div className="event-vis__column">
                {choice(t("manage.results.settings.freezeEndMode"), t("manage.results.help.endMode"), value.FreezeEndMode, [{value: "at_finish", label: t("manage.results.settings.freezeEndAtFinish")}, {value: "manual", label: t("manage.results.settings.freezeEndManual")}], next => change({FreezeEndMode: next}))}
                <div className="event-vis__banner">
                    <button type="button" className="ib-btn" onClick={() => setBanner(true)}>{t("manage.results.settings.banner")}</button>
                    <ManageFieldHelp title={t("manage.results.settings.banner")} help={t("manage.results.help.banner")} />
                </div>
                {bannerTextError && <p className="event-manage-validation" role="alert">{t("manage.results.settings.banner")}: {bannerTextError}</p>}
            </div>
        </div>}
    </section>;

    return <FormPage method="post" id="results-settings-form" className="event-vis" onSubmit={save}>
        <PageName>{t("manage.nav.resultsSettings")}</PageName>
        <PageAction><CancelChanges dirty={dirty} disabled={saving} onCancel={() => {setEdit(null); setRefused(false);}} /><EventButton form="results-settings-form" saveDirty={dirty} className="ib-btn ib-btn--primary" type="submit" disabled={!canManage || saving || !valid} busy={saving} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton></PageAction>
        {!canManage && <div className="event-manage-notice" role="status"><Info size={18} aria-hidden="true" />{t("manage.results.settings.readOnly")}</div>}

        <FormCard title={t("manage.results.settings.visibility")}>
            <ChoiceTiles legend={t("manage.results.settings.visibility")} value={value.ScoreboardVisibility} disabled={disabled} onChange={next => change({ScoreboardVisibility: next})}
                options={([[2, <EveryonePicture key="2" />], [1, <MembersPicture key="1" />], [0, <StaffOnlyPicture key="0" />]] as const).map(([option, picture]) => ({value: option as Form["ScoreboardVisibility"], picture, label: t(`manage.results.settings.visibility.${option}`), line: t(`manage.results.settings.visibility.hint.${option}`)}))} />
        </FormCard>

        <div className="event-vis__pair">
            <section className="ib-form-card event-vis__card" aria-label={t("manage.results.see.click")}>
                <div className="event-vis__head"><h2>{t("manage.results.see.click")}</h2><ManageFieldHelp title={t("manage.results.see.click")} help={t("manage.results.help.solves")} /></div>
                <Seg label={t("manage.results.see.click")} value={value.SolvesVisibility} disabled={disabled} onChange={next => change({SolvesVisibility: next})}
                    options={(["names", "count", "hidden"] as const).map(option => ({value: option, label: t(`manage.results.see.solves.${option}`)}))} />
            </section>
            <section className="ib-form-card event-vis__card" aria-label={lastAnswerLabel}>
                <div className="event-vis__head">
                    <h2>{lastAnswerLabel}</h2>
                    <ManageFieldHelp title={lastAnswerLabel} help={t("manage.results.help.lastAnswer")} />
                    <EventSwitch className="event-vis__head-switch" checked={value.ShowLastAnswer} disabled={disabled} onCheckedChange={checked => change({ShowLastAnswer: checked})} ariaLabel={lastAnswerLabel} />
                </div>
            </section>
        </div>
        {freeze}

        <DialogModal open={banner} onClose={() => setBanner(false)} title={t("manage.results.settings.bannerTitle")}
            footer={<button type="button" className="ib-btn ib-btn--primary" onClick={() => setBanner(false)}>{t("manage.results.settings.bannerDone")}</button>}>
            <div className="event-manage-field">
                <ManageFieldLabel htmlFor="results-freeze-banner-text" title={t("manage.results.settings.freezeBannerText")} help={t("manage.results.settings.freezeBannerTextHelp", {max: BANNER_TEXT_MAX})} />
                <textarea id="results-freeze-banner-text" className="event-manage-input" rows={3} value={value.FreezeBannerText} disabled={disabled}
                    placeholder={t("scoreboard.frozenDefaultMessage")} aria-invalid={!!bannerTextError || undefined}
                    aria-describedby={bannerTextError ? "results-freeze-banner-error" : undefined} onChange={event => change({FreezeBannerText: event.target.value})} />
                {bannerTextError && <p id="results-freeze-banner-error" className="event-manage-validation" role="alert">{bannerTextError}</p>}
            </div>
            <div className="event-manage-field">
                <ManageFieldLabel title={t("manage.results.settings.freezeBannerLevel")} help={t("manage.results.settings.freezeBannerLevelHelp")} required />
                <EventSelect ariaLabel={t("manage.results.settings.freezeBannerLevel")} value={value.FreezeBannerLevel} options={bannerLevels.map(level => ({value: level, label: t(`manage.banners.level.${level}`)}))}
                    onValueChange={next => change({FreezeBannerLevel: next as ResultsSettingsInput["FreezeBannerLevel"]})} disabled={disabled} />
            </div>
        </DialogModal>
    </FormPage>;
}

"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useId, useState, type ReactNode} from "react";
import {DialogModal} from "@/components/event/DialogModal";
import {EventButton} from "@/components/ui/EventButton";
import {EventDateTimePicker} from "@/components/ui/EventDateTimePicker";
import {EventNumberInput} from "@/components/ui/EventNumberInput";
import {localDateTime} from "../stagesModel";
import {useUnsavedGuard} from "../manualDraft";
import {SHOWING, untilOf, type Showing, type Until} from "./showingModel";
// The dialog opens on the task page too: it brings its own looks.
import "./challengesManage.css";

/** The time the setting has to stay within: the event's, or the part's of the module. An unknown edge is not checked. */
export type ShowingWindow = {start: string | null; end: string | null};

const toISO = (value: string) => value ? new Date(value).toISOString() : null;
// The server's bound of a relative time: a year.
const MAX_MINUTES = 366 * 24 * 60;
const minutesFit = (value: string) => Number(value) >= 1 && Number(value) <= MAX_MINUTES;
const toSeconds = (value: string) => minutesFit(value) ? Number(value) * 60 : null;
const minutesText = (seconds: number | null, fallback: number) => String(seconds ? Math.round(seconds / 60) : fallback);
const msOf = (value: string | null) => value ? Date.parse(value) : null;
const nextHour = () => {const date = new Date(); date.setHours(date.getHours() + 1, 0, 0, 0); return date.toISOString();};

/** The setting “show” of one or several modules: when they show and until when. Mounted only while open. */
export function ShowingDialog({initial, subject, several = false, inPart, window: bounds = {start: null, end: null}, busy, error, onCancel, onSave}: {
    initial: Showing; subject: string; several?: boolean; inPart: boolean; window?: ShowingWindow; busy: boolean; error?: string;
    onCancel: () => void; onSave: (showing: Showing) => void;
}) {
    const t = useT()
    const id = useId();
    const [mode, setMode] = useState(initial.OpenMode);
    // Every field stands filled with a sensible value; it counts only while its choice is ticked.
    const [suggested] = useState(() => {
        const start = msOf(bounds.start);
        const opens = start !== null && start > Date.now() ? bounds.start! : nextHour();
        return {opens, closes: bounds.end ?? new Date(Date.parse(opens) + 3_600_000).toISOString()};
    });
    const [openAt, setOpenAt] = useState(localDateTime(initial.OpenAt ?? suggested.opens));
    const [openAfter, setOpenAfter] = useState(minutesText(initial.OpenAfterSeconds, 30));
    const [until, setUntil] = useState<Until>(untilOf(initial));
    const [closeAt, setCloseAt] = useState(localDateTime(initial.CloseAt ?? suggested.closes));
    const [closeAfter, setCloseAfter] = useState(minutesText(initial.CloseAfterSeconds, 60));
    const [asked, setAsked] = useState(false);

    const fields = JSON.stringify([mode, openAt, openAfter, until, closeAt, closeAfter]);
    const [opened] = useState(fields);
    useUnsavedGuard("module-showing", fields !== opened);

    const chosen = mode !== SHOWING.notChosen;
    const value: Showing = {
        OpenMode: mode,
        OpenAt: mode === SHOWING.atTime ? toISO(openAt) : null,
        OpenAfterSeconds: mode === SHOWING.afterStart ? toSeconds(openAfter) : null,
        CloseAt: chosen && until === "at" ? toISO(closeAt) : null,
        CloseAfterSeconds: chosen && until === "after" ? toSeconds(closeAfter) : null,
    };
    const incomplete = (mode === SHOWING.atTime && !value.OpenAt) || (mode === SHOWING.afterStart && !value.OpenAfterSeconds)
        || (chosen && until === "at" && !value.CloseAt) || (chosen && until === "after" && !value.CloseAfterSeconds);

    // When the module shows and goes, as far as it is known, to say at the field what does not fit.
    const start = msOf(bounds.start), end = msOf(bounds.end);
    const opens = mode === SHOWING.atStart ? start
        : mode === SHOWING.afterStart && start !== null && value.OpenAfterSeconds ? start + value.OpenAfterSeconds * 1000
        : mode === SHOWING.atTime ? msOf(value.OpenAt) : null;
    const closes = !chosen ? null : until === "at" ? msOf(value.CloseAt) : until === "after" && opens !== null && value.CloseAfterSeconds ? opens + value.CloseAfterSeconds * 1000 : null;
    const moment = (ms: number) => new Date(ms).toLocaleString(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"});
    const outside = t(inPart ? "manage.showing.pick.outsidePart" : "manage.showing.pick.outsideEvent", {from: start === null ? "…" : moment(start), to: end === null ? "…" : moment(end)});
    const openError = opens === null || mode === SHOWING.atStart ? ""
        : (start !== null && opens < start) || (end !== null && opens >= end) ? outside : "";
    const closeError = closes === null ? ""
        : opens !== null && closes <= opens ? t("manage.showing.order")
        : (start !== null && closes <= start) || (end !== null && closes > end) ? outside : "";

    // The words and the field of one choice stand in one line; the field works while the choice is ticked.
    const row = (group: string, checked: boolean, pick: () => void, label: string, name?: string, field?: ReactNode, tail?: string, problem = "") => {
        const problemID = `${id}-${group}-problem`;
        return <div className="event-showing__choice">
            <div className="event-showing__line">
                <label><input type="radio" name={`${id}-${group}`} aria-label={name} checked={checked} disabled={busy || (group === "close" && !chosen)} onChange={() => {pick(); setAsked(false);}} /><span>{label}</span></label>
                {field}
                {tail && <span aria-hidden="true">{tail}</span>}
            </div>
            {checked && problem && <p className="event-manage-validation" id={problemID} role="alert">{problem}</p>}
        </div>;
    };
    const described = (group: string, problem: string) => problem ? `${id}-${group}-problem` : undefined;
    const minutes = (group: string, label: string, text: string, set: (value: string) => void, active: boolean, problem: string) => {
        const invalid = active && !minutesFit(text);
        const shown = invalid ? t("manage.showing.pick.minutesRange", {max: MAX_MINUTES}) : problem;
        return {problem: shown, field: <EventNumberInput className="event-manage-input event-showing__number" aria-label={label} aria-invalid={active && !!shown} aria-describedby={active ? described(group, shown) : undefined} value={text} maxLength={6} disabled={busy || !active} onChange={set} />};
    };
    const date = (group: string, label: string, text: string, set: (value: string) => void, active: boolean, problem: string) =>
        <span className="event-showing__date"><EventDateTimePicker ariaLabel={label} value={text} onChange={set} disabled={busy || !active} aria-invalid={active && !!problem} aria-describedby={active ? described(group, problem) : undefined} /></span>;

    const after = minutes("open", t("manage.showing.minutes"), openAfter, setOpenAfter, mode === SHOWING.afterStart, openError);
    const hideAfter = minutes("close", t("manage.showing.untilMinutes"), closeAfter, setCloseAfter, chosen && until === "after", closeError);

    function save() {
        if (!chosen) {setAsked(true); return;}
        onSave(value);
    }

    return <DialogModal open onClose={() => {if (!busy) onCancel();}} size="sm" title={t(several ? "manage.showing.titleSeveral" : "manage.showing.title")} description={subject}
        footer={<><button className="ib-btn" type="button" disabled={busy} onClick={onCancel}>{t("common.cancel")}</button>
            <EventButton className="ib-btn ib-btn--primary" type="button" disabled={incomplete || !!openError || !!closeError} busy={busy} busyLabel={t("common.busy.saving")} onClick={save}>{t("common.save")}</EventButton></>}>
        <div className="event-showing">
            <fieldset aria-describedby={asked ? `${id}-choose` : undefined}>
                <legend>{t("manage.showing.pick.show")}</legend>
                {row("open", mode === SHOWING.atStart, () => setMode(SHOWING.atStart), t(inPart ? "manage.showing.pick.atPartStart" : "manage.showing.pick.atStart"))}
                {row("open", mode === SHOWING.afterStart, () => setMode(SHOWING.afterStart), t("manage.showing.pick.after"), t("manage.showing.pick.afterStartName"), after.field, t("manage.showing.pick.afterStartTail"), after.problem)}
                {row("open", mode === SHOWING.atTime, () => setMode(SHOWING.atTime), t("manage.showing.pick.atTime"), undefined, date("open", t("manage.showing.date"), openAt, setOpenAt, mode === SHOWING.atTime, openError), undefined, openError)}
                {row("open", mode === SHOWING.byButton, () => setMode(SHOWING.byButton), t("manage.showing.pick.byButton"))}
                {asked && <p className="event-manage-validation" id={`${id}-choose`} role="alert">{t("manage.showing.pick.choose")}</p>}
            </fieldset>
            <fieldset disabled={!chosen}>
                <legend>{t("manage.showing.pick.hide")}</legend>
                {row("close", until === "end", () => setUntil("end"), t("manage.showing.pick.keep"))}
                {row("close", until === "after", () => setUntil("after"), t("manage.showing.pick.after"), t("manage.showing.pick.hideAfterName"), hideAfter.field, t("manage.showing.pick.afterShowTail"), hideAfter.problem)}
                {row("close", until === "at", () => setUntil("at"), t("manage.showing.pick.atTime"), undefined, date("close", t("manage.showing.untilDate"), closeAt, setCloseAt, chosen && until === "at", closeError), undefined, closeError)}
            </fieldset>
        </div>
        {error && <p className="event-manage-feedback event-manage-feedback--error" role="alert">{error}</p>}
    </DialogModal>;
}

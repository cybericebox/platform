"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import {DialogModal} from "@/components/event/DialogModal";
import {EventButton} from "@/components/ui/EventButton";
import {EventDateTimePicker} from "@/components/ui/EventDateTimePicker";
import {EventNumberInput} from "@/components/ui/EventNumberInput";
import {EventSelect} from "@/components/ui/EventSelect";
import {localDateTime} from "../stagesModel";
import {SHOWING, untilOf, type Showing, type Until} from "./showingModel";

const toISO = (value: string) => value ? new Date(value).toISOString() : null;
const toSeconds = (value: string) => Number(value) > 0 ? Number(value) * 60 : null;
const minutesText = (seconds: number | null) => seconds ? String(Math.round(seconds / 60)) : "";

/** The setting “show” of one or several modules: when they show and until when. Mounted only while open. */
export function ShowingDialog({initial, subject, inPart, busy, error, onCancel, onSave}: {
    initial: Showing; subject: string; inPart: boolean; busy: boolean; error?: string;
    onCancel: () => void; onSave: (showing: Showing) => void;
}) {
    const t = useT()
    const [mode, setMode] = useState(initial.OpenMode);
    const [openAt, setOpenAt] = useState(localDateTime(initial.OpenAt));
    const [openAfter, setOpenAfter] = useState(minutesText(initial.OpenAfterSeconds));
    const [until, setUntil] = useState<Until>(untilOf(initial));
    const [closeAt, setCloseAt] = useState(localDateTime(initial.CloseAt));
    const [closeAfter, setCloseAfter] = useState(minutesText(initial.CloseAfterSeconds));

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
    const order = !!value.OpenAt && !!value.CloseAt && value.OpenAt >= value.CloseAt;

    const problem = error ?? (order ? t("manage.showing.order") : "");

    return <DialogModal open onClose={() => {if (!busy) onCancel();}} size="sm" title={t("manage.showing.title")} description={subject}
        footer={<><button className="ib-btn" type="button" disabled={busy} onClick={onCancel}>{t("common.cancel")}</button>
            <EventButton className="ib-btn ib-btn--primary" type="button" disabled={incomplete || order} busy={busy} busyLabel={t("common.busy.saving")} onClick={() => onSave(value)}>{t("common.save")}</EventButton></>}>
        <div className="event-showing">
            <div className="event-manage-field">{t("manage.showing.label")}
                <EventSelect ariaLabel={t("manage.showing.label")} value={String(mode)} onValueChange={next => setMode(Number(next))} options={[
                    {value: String(SHOWING.notChosen), label: t("manage.showing.notChosen")},
                    {value: String(SHOWING.atStart), label: t(inPart ? "manage.showing.atPartStart" : "manage.showing.atStart")},
                    {value: String(SHOWING.afterStart), label: t("manage.showing.afterStartOption")},
                    {value: String(SHOWING.atTime), label: t("manage.showing.atTimeOption")},
                    {value: String(SHOWING.byButton), label: t("manage.showing.byButton")},
                ]} /></div>
            {mode === SHOWING.afterStart && <label className="event-manage-field">{t("manage.showing.minutes")}
                <EventNumberInput value={openAfter} onChange={setOpenAfter} /></label>}
            {mode === SHOWING.atTime && <div className="event-manage-field">{t("manage.showing.date")}
                <EventDateTimePicker ariaLabel={t("manage.showing.date")} value={openAt} onChange={setOpenAt} /></div>}
            {chosen && <div className="event-manage-field">{t("manage.showing.untilLabel")}
                <EventSelect ariaLabel={t("manage.showing.untilLabel")} value={until} onValueChange={next => setUntil(next as Until)} options={[
                    {value: "end", label: t("manage.showing.untilEnd")},
                    {value: "after", label: t("manage.showing.untilAfterOption")},
                    {value: "at", label: t("manage.showing.untilAtOption")},
                ]} /></div>}
            {chosen && until === "after" && <label className="event-manage-field">{t("manage.showing.untilMinutes")}
                <EventNumberInput value={closeAfter} onChange={setCloseAfter} /></label>}
            {chosen && until === "at" && <div className="event-manage-field">{t("manage.showing.untilDate")}
                <EventDateTimePicker ariaLabel={t("manage.showing.untilDate")} value={closeAt} onChange={setCloseAt} /></div>}
        </div>
        {problem && <p className="event-manage-feedback event-manage-feedback--error" role="alert">{problem}</p>}
    </DialogModal>;
}

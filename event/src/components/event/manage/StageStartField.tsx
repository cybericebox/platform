"use client";

import { useT } from "@/i18n/useT"

export const START_BY_SCHEDULE = 0;
export const START_BY_BUTTON = 1;
export const MAX_COUNTDOWN_SECONDS = 120;

// How a stage starts: at its time, or when the organiser presses the button (then its dates are the plan and the
// countdown runs from the press to the opening).
export function StageStartField({id, mode, countdown, disabled, onMode, onCountdown}: {
    id: string; mode: number; countdown: number; disabled: boolean; onMode: (mode: number) => void; onCountdown: (seconds: number) => void;
}) {
    const t = useT()
    const invalid = countdown < 0 || countdown > MAX_COUNTDOWN_SECONDS || !Number.isInteger(countdown);
    return <div className="event-stage__start">
        <div className="event-stage__start-row">
            <div className="event-stage__date-source" role="radiogroup" aria-label={t("manage.stages.start")}>
                <label><input type="radio" name={`${id}-start`} checked={mode === START_BY_SCHEDULE} disabled={disabled} onChange={() => onMode(START_BY_SCHEDULE)} /><span>{t("manage.stages.start.schedule")}</span></label>
                <label><input type="radio" name={`${id}-start`} checked={mode === START_BY_BUTTON} disabled={disabled} onChange={() => onMode(START_BY_BUTTON)} /><span>{t("manage.stages.start.button")}</span></label>
            </div>
            {mode === START_BY_BUTTON && <label className="event-stage__countdown" htmlFor={`${id}-countdown`}>
                <span>{t("manage.stages.countdown")}</span>
                <input id={`${id}-countdown`} className="event-manage-input" type="number" inputMode="numeric" min={0} max={MAX_COUNTDOWN_SECONDS} step={1} value={Number.isFinite(countdown) ? countdown : ""} disabled={disabled}
                    aria-invalid={invalid || undefined} aria-describedby={invalid ? `${id}-countdown-error` : undefined} onChange={event => onCountdown(event.target.value === "" ? Number.NaN : Number(event.target.value))} />
            </label>}
        </div>
        {mode === START_BY_BUTTON && <p className="event-stage__lead">{t("manage.stages.start.buttonHelp")}</p>}
        {mode === START_BY_BUTTON && invalid && <p id={`${id}-countdown-error`} className="event-manage-validation" role="alert">{t("manage.stages.countdownInvalid", {max: MAX_COUNTDOWN_SECONDS})}</p>}
    </div>;
}

export const countdownValid = (seconds: number) => Number.isInteger(seconds) && seconds >= 0 && seconds <= MAX_COUNTDOWN_SECONDS;

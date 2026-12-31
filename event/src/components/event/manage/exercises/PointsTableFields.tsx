"use client";

import {PlainNumberField} from "@ui/controls/number-field"
import { useT } from "@/i18n/useT"
import {POINTS_LEVELS, type PointsTable} from "@/api/manage";
import {MAX_TASK_POINTS, numberOf} from "./scoringModel";
import {ManageFieldLabel} from "../ManageFieldLabel";
import {taskDifficultyKey} from "@ui/difficulty/difficulty";

const pointsValid = (value: number) => Number.isInteger(value) && value >= 1 && value <= MAX_TASK_POINTS;
export const tableValid = (table: PointsTable) => POINTS_LEVELS.every(level => pointsValid(table[level]));

// The points a task gets by its difficulty: the only source of points (the maximum in dynamic scoring).
export function PointsTableFields({title, table, onChange, disabled}: {title: string; table: PointsTable; onChange: (next: PointsTable) => void; disabled: boolean}) {
    const t = useT()
    return <fieldset className="event-scoring__table" disabled={disabled}>
        <legend className="ib-sr">{title}</legend>
        {POINTS_LEVELS.map(level => {
            const value = table[level];
            const invalid = !pointsValid(value);
            const field = `score-points-${level}`;
            return <div className="event-manage-field" key={level}><ManageFieldLabel htmlFor={field} title={t(taskDifficultyKey(level))} />
                <PlainNumberField id={field} className="event-manage-input" min={1} max={MAX_TASK_POINTS} step={1} required value={Number.isNaN(value) ? "" : value}
                    aria-invalid={invalid} aria-describedby={invalid ? `${field}-error` : undefined} onChange={changeEvent => onChange({...table, [level]: numberOf(changeEvent.target.value)})} />
                {invalid && <p className="event-manage-validation" id={`${field}-error`} role="alert">{t("manage.challenges.scoring.maxInvalid", {max: MAX_TASK_POINTS})}</p>}</div>;
        })}
    </fieldset>;
}

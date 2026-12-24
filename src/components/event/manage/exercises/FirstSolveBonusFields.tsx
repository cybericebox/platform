"use client";

import { useT } from "@/i18n/useT"
import type {ManageScoring, ManageScoringInput} from "@/api/manage";
import {ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {numberOf, type ScoringMode} from "./scoringModel";

// The bonus for the first three solves, as one block of the scoring form: its draft, what it sends and its fields.
type Percents = [number, number, number];
export type BonusDraft = {on: boolean; percents: Percents};

// Offered when the bonus is switched on.
const suggested: Percents = [10, 5, 3];
const places = ["manage.challenges.scoring.bonusFirst", "manage.challenges.scoring.bonusSecond", "manage.challenges.scoring.bonusThird"] as const;
const percentValid = (value: number) => Number.isInteger(value) && value >= 0 && value <= 100;

// Scoring by order and by time rewards an early solve already; an older backend sends no percents.
export const bonusOffered = (saved: ManageScoring, mode: ScoringMode) => !!saved.FirstSolveBonus && (mode === 0 || mode === 1);

export function bonusDraftOf(saved: ManageScoring): BonusDraft {
    const on = !!saved.FirstSolveBonus?.some(percent => percent > 0);
    return {on, percents: on ? saved.FirstSolveBonus! : suggested};
}

// Without the field the server keeps what it has.
export function bonusInputOf(draft: BonusDraft, mode: ScoringMode): Pick<ManageScoringInput, "FirstSolveBonus"> {
    return mode === 0 || mode === 1 ? {FirstSolveBonus: draft.on ? draft.percents : [0, 0, 0]} : {};
}

export const bonusValid = (draft: BonusDraft) => !draft.on || draft.percents.every(percentValid);

export function FirstSolveBonusFields({draft, onChange, disabled}: {draft: BonusDraft; onChange: (next: BonusDraft) => void; disabled: boolean}) {
    const t = useT()
    return <>
        <div className="event-challenge-settings__force">
            <EventSwitch className="event-manage-form__switch" checked={draft.on} onCheckedChange={on => onChange({...draft, on})} disabled={disabled} label={t("manage.challenges.scoring.bonus")} />
            <p>{t("manage.challenges.scoring.bonusNote")}</p>
        </div>
        {draft.on && <div className="event-manage-fields-three">
            {places.map((label, place) => {
                const value = draft.percents[place];
                const invalid = !percentValid(value);
                const field = `score-bonus-${place + 1}`;
                return <div className="event-manage-field" key={label}><ManageFieldLabel htmlFor={field} title={t(label)} required />
                    <input id={field} className="event-manage-input" type="number" inputMode="numeric" min={0} max={100} step={1} required value={Number.isNaN(value) ? "" : value} aria-invalid={invalid} aria-describedby={invalid ? `${field}-error` : undefined}
                        onChange={changeEvent => onChange({...draft, percents: draft.percents.map((percent, i) => i === place ? numberOf(changeEvent.target.value) : percent) as Percents})} disabled={disabled} />
                    {invalid && <p className="event-manage-validation" id={`${field}-error`} role="alert">{t("manage.challenges.scoring.bonusInvalid")}</p>}</div>;
            })}
        </div>}
    </>;
}

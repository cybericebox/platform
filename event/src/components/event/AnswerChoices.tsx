"use client";

import type {FormField} from "@/api/manageParticipantForm";
import "./answerChoices.css";

// A one-of-options question drawn as buttons, and a number drawn as a scale: native radios, the chosen one has its dot.
export function AnswerChoices({field, id, value, onChange, disabled, invalid, describedBy}: {
    field: FormField; id: string; value: unknown; onChange: (value: string | number) => void; disabled?: boolean; invalid?: boolean; describedBy?: string;
}) {
    const scale = field.look === "scale";
    const options: (string | number)[] = scale ? Array.from({length: field.scaleMax ?? 5}, (_, index) => index + 1) : field.options ?? [];
    return <span className={scale ? "answer-scale" : "answer-radios"} id={id} role="radiogroup" aria-label={field.label} aria-invalid={invalid || undefined} aria-describedby={describedBy}>
        {scale && field.lowLabel && <span className="answer-scale__end">{field.lowLabel}</span>}
        {options.map(option => <label key={option}>
            <input type="radio" name={id} checked={value === option} disabled={disabled} onChange={() => onChange(option)} />
            <span>{option}</span>
        </label>)}
        {scale && field.highLabel && <span className="answer-scale__end">{field.highLabel}</span>}
    </span>;
}

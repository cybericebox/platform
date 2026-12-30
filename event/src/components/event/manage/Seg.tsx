"use client";

import {useId} from "react";
import "./seg.css";

// A segmented choice of one: native radios, so the arrows move it and a form reads it, drawn as the design system's
// `ib-seg`.
export function Seg<T extends string>({label, value, options, onChange, disabled}: {
    label: string; value: T; options: {value: T; label: string; disabled?: boolean}[]; onChange: (value: T) => void; disabled?: boolean;
}) {
    const name = useId();
    return <div className="ib-seg ib-seg--block event-seg" role="radiogroup" aria-label={label}>
        {options.map(option => <label key={option.value} className="event-seg__option">
            <input className="ib-sr" type="radio" name={name} checked={value === option.value} disabled={disabled || option.disabled} onChange={() => onChange(option.value)} aria-label={option.label} />
            <b>{option.label}</b>
        </label>)}
    </div>;
}

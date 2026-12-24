"use client";

import { useT } from "@/i18n/useT"
import {useId, useState, type ReactNode} from "react";
import {CircleHelp} from "lucide-react";
import {ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {EventTooltip} from "@/components/ui/EventTooltip";

// One setting of the Live editor in the /manage form style: the label with
// its (?) help and the required mark, the control, then an optional note
// (a recommendation) or warning under it.
export function LiveField({label, help, required = false, note, warning, error, children}: {
    label: string; help?: string; required?: boolean; note?: ReactNode; warning?: ReactNode; error?: string | null;
    children: (id: string) => ReactNode;
}) {
    const id = useId();
    return <div className="event-live-field" role={error ? "group" : undefined} aria-label={error ? label : undefined} aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-error` : undefined}>
        <ManageFieldLabel title={label} help={help} htmlFor={id} required={required} />
        {children(id)}
        {note && <small>{note}</small>}
        {error && <small id={`${id}-error`} className="event-manage-validation" role="alert">{error}</small>}
        {warning && <small className="event-live-field__warning" role="status">{warning}</small>}
    </div>;
}

// A whole number in [min, max]: typing keeps a draft, every valid value is
// applied at once, and leaving the field restores the last valid one.
export function LiveNumberInput({id, value, min, max, disabled, onChange}: {id: string; value: number; min: number; max: number; disabled: boolean; onChange: (value: number) => void}) {
    const [draft, setDraft] = useState<string | null>(null);
    return <input id={id} className="event-manage-input" type="number" inputMode="numeric" min={min} max={max} step={1} disabled={disabled}
        value={draft ?? (Number.isFinite(value) ? value : "")}
        onChange={event => {
            setDraft(event.target.value);
            const next = event.target.valueAsNumber;
            if (Number.isInteger(next) && next >= min && next <= max) onChange(next);
        }}
        onBlur={() => setDraft(null)} />;
}

const hexPattern = /^#[0-9a-fA-F]{6}$/;

// A #RRGGBB colour: the swatch opens the system picker, the text field takes
// a typed value. Typing keeps a draft; only a whole colour is applied, and an
// unfinished one shows its error under the field until it is fixed.
export function LiveColorField({label, help, value, disabled, warning, onChange}: {
    label: string; help?: string; value: string; disabled: boolean; warning?: ReactNode; onChange: (value: string) => void;
}) {
    const t = useT()
    const [draft, setDraft] = useState<string | null>(null);
    const shown = draft ?? value;
    const error = draft !== null && !hexPattern.test(draft) ? t("manage.live.color.invalid") : null;
    return <LiveField label={label} help={help} error={error} warning={warning}>
        {id => <div className="event-manage-color">
            <label className="event-color-picker"><span className="event-color-swatch" style={{backgroundColor: value}} />
                <input type="color" aria-label={t("manage.live.color.pick", {title: label.toLowerCase()})} value={value.toLowerCase()} disabled={disabled}
                    onChange={event => {setDraft(null); onChange(event.target.value.toUpperCase());}} />
            </label>
            <input id={id} className="event-manage-input" value={shown} maxLength={7} disabled={disabled} spellCheck={false}
                aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-error` : undefined}
                onChange={event => {
                    const next = event.target.value.trim();
                    setDraft(next);
                    if (hexPattern.test(next)) onChange(next.toUpperCase());
                }}
                onBlur={() => {if (draft !== null && hexPattern.test(draft)) setDraft(null);}} />
        </div>}
    </LiveField>;
}

// A labelled segmented choice (S / M / L, mode) in the same field frame.
export function LiveSegmented<T extends string>({label, help, value, options, disabled, warning, onChange}: {
    label: string; help: string; value: T; options: {value: T; label: string}[]; disabled: boolean; warning?: string; onChange: (value: T) => void;
}) {
    const id = useId();
    return <div className="event-live-field">
        <ManageFieldLabel title={label} help={help} />
        <div className="ib-seg ib-seg--block" role="group" aria-label={label} aria-describedby={warning ? `${id}-warning` : undefined}>
            {options.map(option => <button key={option.value} type="button" disabled={disabled} aria-pressed={value === option.value} onClick={() => onChange(option.value)}>{option.label}</button>)}
        </div>
        {warning && <small id={`${id}-warning`} className="event-live-field__warning" role="status">{warning}</small>}
    </div>;
}

// An on/off setting: the switch with its label beside it and the (?) help.
export function LiveSwitch({label, help, checked, disabled, onChange}: {label: string; help: string; checked: boolean; disabled: boolean; onChange: (checked: boolean) => void}) {
    const t = useT()
    return <div className="event-live-switch">
        <EventSwitch checked={checked} disabled={disabled} onCheckedChange={onChange} label={label} />
        <EventTooltip help content={<span className="event-brand-tooltip-copy">{help}</span>}>{id => <button className="event-brand-help" type="button" aria-label={t("manage.fields.aboutField", {title: label})} aria-describedby={id}><CircleHelp size={15} /></button>}</EventTooltip>
    </div>;
}

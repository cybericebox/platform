"use client";

import {useId, type ReactNode} from "react";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {useT} from "@/i18n/useT";
import "./notify.css";

// «Tell them about it» beside an organiser's action: a switch, and the ready message, seen at once and editable for this
// one sending. `value` is what will be sent; `children` shows what the letter adds by itself.
export function NotifyBlock({label, textLabel, checked, onChecked, value, defaultValue, onChange, maxLength, error, disabled = false, children}: {
    label: string; textLabel: string; checked: boolean; onChecked: (checked: boolean) => void; value: string; defaultValue: string;
    onChange: (value: string | null) => void; maxLength: number; error?: string; disabled?: boolean; children?: ReactNode;
}) {
    const t = useT();
    const id = useId();
    return <div className="event-notify">
        <EventCheckbox label={label} checked={checked} onCheckedChange={onChecked} disabled={disabled} />
        {checked && <>
            <textarea className="event-manage-input" rows={4} maxLength={maxLength} aria-label={textLabel} aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-error` : undefined}
                value={value} disabled={disabled} onChange={change => onChange(change.target.value)} />
            {error && <p id={`${id}-error`} className="event-manage-validation" role="alert">{error}</p>}
            {value !== defaultValue && <button type="button" className="ib-link event-notify__restore" disabled={disabled} onClick={() => onChange(null)}>{t("manage.notify.restore")}</button>}
            {children && <div className="event-notify__example">{children}</div>}
        </>}
    </div>;
}

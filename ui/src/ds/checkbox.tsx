"use client"

import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from "react"
import { cn } from "@host/utils/cn"

/** ds-v2 `.ib-check` over a native checkbox, with the native props the table needs (ref for "some chosen"). */
export function Checkbox({ className, label, id, ...props }: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode; ref?: Ref<HTMLInputElement> }) {
  const generated = useId()
  return <label className={cn("ib-check", className)}>
    <input {...props} id={id ?? generated} type="checkbox" />
    <span className="ib-check__box" aria-hidden="true" />
    {label !== undefined && <span>{label}</span>}
  </label>
}

/** One item among several choices or an acceptance: ds-v2 `.ib-check` over a native checkbox. */
export function CheckboxField({checked, onCheckedChange, disabled = false, label, ariaLabel, id, className = ""}: {
    checked: boolean; onCheckedChange?: (checked: boolean) => void;
    disabled?: boolean; label?: ReactNode; ariaLabel?: string; id?: string; className?: string;
}) {
    return <label className={`ib-check ${className}`.trim()}>
        <input id={id} type="checkbox" checked={checked} disabled={disabled} aria-label={ariaLabel} onChange={event => onCheckedChange?.(event.target.checked)} readOnly={!onCheckedChange} />
        <span className="ib-check__box" aria-hidden="true" />
        {label !== undefined && <span>{label}</span>}
    </label>;
}

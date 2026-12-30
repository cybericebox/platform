"use client"

import { useT } from "@host/i18n/useT"
import { Input } from "@host/components/ui/input"
import { FieldLabel } from "@host/components/ui/field-label"

/** The name of a saved template with its error beside it. */
export function TemplateNameField({ id, value, max, onChange, onBlur, error }: { id: string; value: string; max: number; onChange: (value: string) => void; onBlur?: () => void; error: string }) {
  const t = useT()
  return <div>
    <FieldLabel required htmlFor={id} help={t("ui.tpl.message.nameHelp")}>{t("ui.tpl.message.name")}</FieldLabel>
    <Input id={id} value={value} maxLength={max} autoComplete="off" className="w-full" aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}
      onChange={(event) => onChange(event.target.value)} onBlur={onBlur} />
    {error && <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-(--ib-danger)">{error}</p>}
  </div>
}

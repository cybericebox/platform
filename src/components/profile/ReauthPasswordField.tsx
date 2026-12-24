"use client"

import { useT } from "@/i18n/useT"
import { PasswordInput } from "@/components/ui/password-input"

// Current-password field of a confirmation dialog.
export function ReauthPasswordField({ id, hint, value, onChange, disabled, error }: {
  id: string
  hint?: string
  value: string
  onChange: (next: string) => void
  disabled?: boolean
  error?: string | null
}) {
  const t = useT()
  return (
    <div className="space-y-2">
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      <label htmlFor={id} className="text-sm font-medium">{t("profile.security.currentPassword")}</label>
      <PasswordInput
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        autoComplete="current-password"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      {error && <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">{error}</p>}
    </div>
  )
}

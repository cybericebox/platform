"use client"

import { Label } from "@/components/ui/label"
import { PasswordInput } from "@/components/ui/password-input"

import { useT } from "@/i18n/useT"

// Current-password field of a confirmation dialog (delete account, unlink Google).
export function ReauthPasswordField({
  id,
  hint,
  value,
  onChange,
  disabled,
  error,
}: {
  id: string
  hint?: string
  value: string
  onChange: (next: string) => void
  disabled?: boolean
  error?: string | null
}) {
  const t = useT()
  return (
    <div className="space-y-1">
      {hint && <p className="mb-1 text-sm text-dim">{hint}</p>}
      <Label htmlFor={id}>{t("profile.security.currentPassword")}</Label>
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

import * as z from "zod"
import type { RefObject } from "react"

import { passwordError } from "@/components/ui/password-strength"
import type { PasswordPolicy } from "@/lib/passwordPolicy"
import { deferText } from "@/i18n/t"
import { shownDocuments } from "@/lib/settings"

// ---------------------------------------------------------------------------
// Zod schema — client-side validation
// Password and ConfirmPassword are always strings (empty = no password chosen).
//
// The ≥1-method rule depends on whether Google is already linked. We inject
// this as a mutable ref so the stable schema closure can always read the
// latest value without needing to be rebuilt on every render.
// ---------------------------------------------------------------------------
const BaseSetupSchema = z.object({
  FirstName: z
    .string()
    .min(1, { message: "validation.required" })
    .max(255),
  LastName: z
    .string()
    .min(1, { message: "validation.required" })
    .max(255),
  Password: z.string().max(255),
  ConfirmPassword: z.string().max(255),
  AcceptTos: z.boolean(),
})

export type SetupValues = z.infer<typeof BaseSetupSchema>

/**
 * Returns a schema whose superRefine reads hasGoogle from the supplied ref.
 * Call this ONCE (e.g. with React.useMemo / outside re-renders) and update
 * the ref whenever hasGoogle changes.
 */
export function buildSetupSchema(
  hasGoogleRef: RefObject<boolean>,
  policyRef: RefObject<PasswordPolicy>
) {
  return BaseSetupSchema.superRefine((data, ctx) => {
    // An entered password must pass the backend policy (empty = no password).
    if (data.Password) {
      const policy = policyRef.current
      if (passwordError(data.Password, policy)) ctx.addIssue({ code: "custom", message: deferText(() => passwordError(data.Password!, policy) ?? ""), path: ["Password"] })
    }

    // The confirmation is required whenever a password is required or typed, and must match it.
    const passwordRequired = !hasGoogleRef.current
    if (data.Password || passwordRequired) {
      if (!data.ConfirmPassword) {
        ctx.addIssue({ code: "custom", message: "validation.required", path: ["ConfirmPassword"] })
      } else if (data.Password !== data.ConfirmPassword) {
        ctx.addIssue({ code: "custom", message: "validation.passwordsNoMatch", path: ["ConfirmPassword"] })
      }
    }

    // At least one method: password or Google
    const hasPassword = Boolean(data.Password && data.Password.length > 0)
    if (!hasPassword && !hasGoogleRef.current) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "validation.methodRequired",
        path: ["Password"],
      })
    }

    // The consent is required exactly when the page shows a document (a checkbox that is not shown is not asked for). The wording follows
    // what is shown: the Privacy Policy alone has its own text.
    const shown = shownDocuments()
    if (shown.length > 0 && !data.AcceptTos) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: shown.length === 1 && shown[0] === "privacy" ? "validation.policyRequired" : "validation.tosRequired",
        path: ["AcceptTos"],
      })
    }
  })
}


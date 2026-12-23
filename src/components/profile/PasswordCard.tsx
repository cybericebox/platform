"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import { useForm, useWatch, type SubmitHandler } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import * as z from "zod"

import {
  Form,
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@/components/ui/form"
import { PasswordInput } from "@/components/ui/password-input"
import { PasswordStrength, passwordError } from "@/components/ui/password-strength"
import { usePasswordPolicy, type PasswordPolicy } from "@/lib/passwordPolicy"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { FormError, reportFieldOrFormError } from "@/components/ui/form-error"
import { apiPost } from "@/api/client"
import { deferText } from "@/i18n/t"
import type { Account } from "./types"
import { SecurityPage, useRowInfo } from "./SecurityPage"
import { useT, useTextState } from "@/i18n/useT"

// NewPassword is checked against the live backend policy (read from the ref).
function buildSchema(hasPassword: boolean, policyRef: React.RefObject<PasswordPolicy>) {
  return z
    .object({
      OldPassword: z.string().optional(),
      NewPassword: z.string().superRefine((value, ctx) => {
        const policy = policyRef.current
        if (passwordError(value, policy)) ctx.addIssue({ code: "custom", message: deferText(() => passwordError(value, policy) ?? "") })
      }),
      ConfirmPassword: z.string(),
    })
    .superRefine((val, ctx) => {
      if (hasPassword && !val.OldPassword) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["OldPassword"],
          message: "validation.required",
        })
      }
      if (val.NewPassword !== val.ConfirmPassword) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["ConfirmPassword"],
          message: "validation.passwordsNoMatch",
        })
      }
    })
}

type SecurityValues = {
  OldPassword?: string
  NewPassword: string
  ConfirmPassword: string
}

export function PasswordCard({ account }: { account: Account }) {
  const t = useT()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formError, setFormError] = useTextState()
  const submittingRef = useRef(false)

  const policy = usePasswordPolicy()
  const policyRef = useRef(policy)
  useEffect(() => {
    policyRef.current = policy
  }, [policy])

  const schema = useMemo(() => buildSchema(account.HasPassword, policyRef), [account.HasPassword])

  const form = useForm<SecurityValues>({
    resolver: zodResolver(schema),
    mode: "onTouched",
    defaultValues: { OldPassword: "", NewPassword: "", ConfirmPassword: "" },
  })
  const values = useWatch({ control: form.control })
  const hasNewPassword = Boolean(values.NewPassword)
  const ready = hasNewPassword && !passwordError(values.NewPassword ?? "", policy) &&
    values.NewPassword === values.ConfirmPassword && (!account.HasPassword || Boolean(values.OldPassword))

  const onSubmit: SubmitHandler<SecurityValues> = async (data) => {
    if (submittingRef.current || !data.NewPassword) return
    submittingRef.current = true
    setFormError(null)
    setIsSubmitting(true)
    try {
      const body: Record<string, string> = { NewPassword: data.NewPassword }
      if (account.HasPassword && data.OldPassword) {
        body.OldPassword = data.OldPassword
      }
      await apiPost("/api/auth/password/change", body)
      toast.success(() => t("profile.security.saved"))
      const current = form.getValues()
      if (current.OldPassword === data.OldPassword && current.NewPassword === data.NewPassword && current.ConfirmPassword === data.ConfirmPassword) {
        form.reset({ OldPassword: "", NewPassword: "", ConfirmPassword: "" })
      }
    } catch (err) {
      // A 401 is auto-redirected by the api client (passwords are never persisted).
      reportFieldOrFormError(err, setFormError, form.setError, { 20410: "OldPassword", 20409: "NewPassword" })
    } finally {
      submittingRef.current = false
      setIsSubmitting(false)
    }
  }

  useRowInfo("password", { state: account.HasPassword ? t("profile.rows.passwordSet") : t("profile.rows.passwordNotSet") })

  return (
    <SecurityPage section="password" title={t("profile.security.title")}>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="space-y-4"
            noValidate
          >
            {account.HasPassword && (
              <FormField
                control={form.control}
                name="OldPassword"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("profile.security.currentPassword")}</FormLabel>
                    <FormControl>
                      <PasswordInput
                        autoComplete="current-password"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            <FormField
              control={form.control}
              name="NewPassword"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("profile.security.newPassword")}</FormLabel>
                  <FormControl>
                    <PasswordInput
                      autoComplete="new-password"
                      {...field}
                    />
                  </FormControl>
                  <PasswordStrength value={field.value} policy={policy} />
                  <FormMessage className={field.value && form.formState.errors.NewPassword?.type !== "server" ? "hidden" : undefined} />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="ConfirmPassword"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("profile.security.confirmPassword")}</FormLabel>
                  <FormControl>
                    <PasswordInput
                      autoComplete="new-password"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormError message={formError} />
            <div className="flex min-h-10 flex-wrap gap-2">
              <Button
                type="submit"
                disabled={!ready}
                busy={isSubmitting}
                busyLabel={t("common.busy.saving")}
              >
                {t("profile.security.save")}
              </Button>
              {form.formState.isDirty && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => form.reset()}
                >
                  {t("common.reset")}
                </Button>
              )}
            </div>
          </form>
        </Form>
    </SecurityPage>
  )
}

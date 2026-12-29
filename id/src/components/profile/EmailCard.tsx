"use client"

import React, { useState, useEffect, useRef } from "react"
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
import { Input } from "@/components/ui/input"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { FormError, reportFieldOrFormError } from "@/components/ui/form-error"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { apiPost } from "@/api/client"
import { executeCaptcha } from "@/lib/captcha"
import { localizedError } from "@/i18n/apiError"
import { ResendMail, CaptchaError } from "@/components/auth/ResendMail"
import type { Account } from "./types"
import { SecurityPage, useRowInfo } from "./SecurityPage"
import { accountEmailDraftKey } from "@/lib/storageKeys"
import { useT, useTextState } from "@/i18n/useT"

// The server asks to confirm the change (the common dialog); the draft keeps the address only.
const EmailSchema = z.object({
  Email: z.string().trim().toLowerCase().email({ message: "validation.invalidEmail" }),
})
type EmailValues = z.infer<typeof EmailSchema>

export function EmailCard({ account }: { account: Account }) {
  const t = useT()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [emailError, setEmailError] = useTextState()
  const submittingRef = useRef(false)
  const draftKey = accountEmailDraftKey(account.ID)

  const form = useForm<EmailValues>({
    resolver: zodResolver(EmailSchema),
    mode: "onTouched",
    defaultValues: { Email: "" },
  })
  const email = (useWatch({ control: form.control, name: "Email" }) ?? "").trim().toLowerCase()
  const emailChanged = Boolean(email) && email !== account.Email.trim().toLowerCase()

  // Draft persistence: restore on mount, persist edits continuously so the new
  // email survives an auth redirect (client auto-redirects on 401). Cleared on send.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(draftKey)
      // keepDefaultValues: the restored address counts as a change, so "Change email" stays enabled
      if (raw) form.reset({ Email: (JSON.parse(raw) as { Email?: string }).Email ?? "" }, { keepDefaultValues: true })
    } catch {
      /* ignore */
    }
    const sub = form.watch((values) => {
      try {
        // necessary storage: the person typed this text, so it does not depend on the cookie choice
        sessionStorage.setItem(draftKey, JSON.stringify({ Email: values.Email ?? "" }))
      } catch {
        /* ignore */
      }
    })
    return () => sub.unsubscribe()
    // eslint-disable-next-line @eslint-react/exhaustive-deps
  }, [])

  // The change mail; the same request again is "Send again" (the backend limits the pace and asks the bot check).
  const sendChange = async (newEmail: string) => {
    // the bot-check token is good once: the repeat after a confirmation takes a new one
    const body = async () => {
      let recaptchaToken: string | undefined
      try {
        recaptchaToken = await executeCaptcha("emailChange")
      } catch {
        throw new CaptchaError("error.captcha")
      }
      return { Email: newEmail, ...(recaptchaToken ? { RecaptchaToken: recaptchaToken } : {}) }
    }
    await apiPost("/api/auth/account/email", await body(), undefined, { freshBody: body })
  }

  // The address the last link went to: resend repeats the request.
  const [pending, setPending] = useState<{ email: string } | null>(null)
  const changeAddress = () => {
    if (pending) form.setValue("Email", pending.email, { shouldDirty: true })
    setPending(null)
    window.setTimeout(() => form.setFocus("Email"), 0)
  }

  // "Not confirmed" without a request of this visit: resend from here.
  const [resendBusy, setResendBusy] = useState(false)
  const resendUnconfirmed = async () => {
    setResendBusy(true)
    setEmailError(null)
    try {
      await sendChange(account.Email)
      setPending({ email: account.Email })
      toast.success(() => t("mail.resent"))
    } catch (err) {
      setEmailError(() => err instanceof CaptchaError ? t(err.message) : localizedError(err))
    } finally {
      setResendBusy(false)
    }
  }

  const onSubmit: SubmitHandler<EmailValues> = async (data) => {
    if (submittingRef.current || !account.HasPassword || data.Email === account.Email.trim().toLowerCase()) return
    submittingRef.current = true
    setEmailError(null)
    setIsSubmitting(true)
    try {
      await sendChange(data.Email)
      setPending({ email: data.Email })
      const current = form.getValues()
      if (current.Email.trim().toLowerCase() === data.Email) {
        form.reset({ Email: "" })
        try { sessionStorage.removeItem(draftKey) } catch { /* storage may be unavailable */ }
      }
      toast.success(() => t("profile.account.emailSent"))
    } catch (err) {
      if (err instanceof CaptchaError) { setEmailError(() => t(err.message)); return }
      reportFieldOrFormError(err, setEmailError, form.setError, { 20426: "Email", 20302: "Email" })
    } finally {
      submittingRef.current = false
      setIsSubmitting(false)
    }
  }

  const unconfirmed = account.EmailConfirmed ? undefined : t("profile.account.unconfirmed")
  const waiting = pending && pending.email !== account.Email ? t("profile.rows.pendingEmail", { email: pending.email }) : undefined
  useRowInfo("email", { state: account.Email, note: waiting ?? unconfirmed, noteTone: "warn" })

  return (
    <>
      <SecurityPage
        section="email"
        title={t("profile.account.title")}
        hint={
          <>
            {/* a narrow line breaks the address after the "@" first */}
            <span className="[overflow-wrap:anywhere]">{account.Email.split("@")[0]}@<wbr />{account.Email.split("@")[1]}</span>
            {unconfirmed && <span className="ml-2 text-warn">{unconfirmed}</span>}
          </>
        }
      >
          {pending ? (
            <div className="space-y-3 rounded-md border p-3">
              <p className="text-sm">{t("profile.account.linkSentTo", { email: pending.email })}</p>
              <ResendMail resend={() => sendChange(pending.email)} onChangeAddress={changeAddress} />
            </div>
          ) : !account.EmailConfirmed && account.HasPassword ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" busy={resendBusy} busyLabel={t("common.busy.sending")} onClick={() => void resendUnconfirmed()}>
                {t("mail.resend")}
              </Button>
              <Button type="button" variant="ghost" onClick={changeAddress}>{t("mail.changeAddress")}</Button>
            </div>
          ) : null}

          {!account.HasPassword && (
            <Alert variant="warn">
              <AlertDescription>{t("profile.account.emailNeedsPassword")}</AlertDescription>
            </Alert>
          )}

          <Form {...form}>
            <form method="post"
              onSubmit={form.handleSubmit(onSubmit)}
              className="space-y-4"
              noValidate
            >
              <FormField
                control={form.control}
                name="Email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("profile.account.newEmail")}</FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        placeholder={t("common.emailPlaceholder")}
                        autoComplete="email"
                        disabled={!account.HasPassword}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {account.Providers.includes("google") && (
                <p className="text-sm text-dim">{t("profile.account.emailGoogleNote")}</p>
              )}
              <FormError message={emailError} />
              <div className="flex min-h-8 flex-wrap gap-2 pointer-coarse:min-h-11">
                <Button
                  type="submit"
                  disabled={!emailChanged || !account.HasPassword}
                  busy={isSubmitting}
                  busyLabel={t("common.busy.sending")}
                >
                  {t("profile.account.changeEmail")}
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

    </>
  )
}

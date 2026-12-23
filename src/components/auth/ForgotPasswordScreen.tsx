"use client"

import { useEffect } from "react"
import React, { useState } from "react"
import { useForm, type SubmitHandler } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import * as z from "zod"
import { executeCaptcha } from "@/lib/captcha"

import {
  Form,
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { FormError, reportFieldOrFormError } from "@/components/ui/form-error"
import { useUrlParams } from "@/lib/useUrlParams"
import { useGuestOnly } from "@/lib/useGuestOnly"
import { MailCheck } from "lucide-react"
import { AuthLayout } from "./AuthLayout"
import { keepTypedEmail, typedEmail } from "@/lib/typedEmail"
import { AuthHeading, AuthPane, AuthSwitch } from "./parts"
import { ResendMail, CaptchaError } from "./ResendMail"
import { apiPost } from "@/api/client"
import { useT, useTextState } from "@/i18n/useT"

// ---------------------------------------------------------------------------
// Zod schema — mirrors the daemon's JSON body (Email)
// ---------------------------------------------------------------------------
const ForgotPasswordSchema = z.object({
  Email: z.string().email({ message: "validation.invalidEmail" }),
})

type ForgotPasswordValues = z.infer<typeof ForgotPasswordSchema>

// ---------------------------------------------------------------------------
// The form renders at once; an optional ?return_to comes from the URL on the client.
// ---------------------------------------------------------------------------
export function ForgotPasswordScreen() {
  const t = useT()
  const params = useUrlParams()
  const returnTo = params?.get("return_to") ?? undefined
  useGuestOnly(params !== null, returnTo, undefined)

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null)
  const [formError, setFormError] = useTextState()

  const form = useForm<ForgotPasswordValues>({
    resolver: zodResolver(ForgotPasswordSchema),
    mode: "onTouched",
    defaultValues: { Email: typedEmail() },
  })
  // Kept as it changes: the next entry page renders before this one is gone.
  useEffect(() => {
    // only what the person typed: an address filled in by the page (a hint, the last sign-in) is filled in again there
    const subscription = form.watch((values, { type }) => { if (type === "change") keepTypedEmail(values.Email ?? "") })
    return () => subscription.unsubscribe()
  }, [form])

  // Keep return_to on the way back to sign-in.
  const signInHref = returnTo ? `/sign-in?return_to=${encodeURIComponent(returnTo)}` : "/sign-in"

  const onSubmit: SubmitHandler<ForgotPasswordValues> = async (data) => {
    setFormError(null)
    setIsSubmitting(true)

    try {
      try {
        await sendResetMail(data.Email)
      } catch (err) {
        if (err instanceof CaptchaError) { setFormError(() => t(err.message)); return }
        throw err
      }
      setSubmittedEmail(data.Email)
      return
    } catch (err) {
      reportFieldOrFormError(err, setFormError, form.setError, { 20426: "Email" })
    } finally {
      setIsSubmitting(false)
    }
  }

  // The recovery mail; the same request again is "Send again" (the backend limits the pace).
  const sendResetMail = async (email: string) => {
    // The bot check is mandatory on the backend. Always obtain a token (provider none yields a fixed one).
    let recaptchaToken: string | undefined
    try {
      recaptchaToken = await executeCaptcha("forgotPassword")
    } catch {
      throw new CaptchaError("error.captcha")
    }
    const body: Record<string, string> = { Email: email }
    if (recaptchaToken) body.RecaptchaToken = recaptchaToken
    // required:false — surface a 4xx (e.g. reCAPTCHA failure) inline. The daemon
    // otherwise ALWAYS returns success without revealing whether the account
    // exists, so a 2xx is a neutral confirmation, NOT proof the email is registered.
    await apiPost("/api/auth/password/reset-request", body, undefined, { required: false })
  }

  // ---------------------------------------------------------------------------
  // Success state: neutral confirmation — does NOT confirm the account exists.
  // ---------------------------------------------------------------------------
  if (submittedEmail !== null) {
    return (
      <AuthLayout reversed={true} variant="recover">
        <AuthPane>
          <MailCheck size={32} className="text-action" aria-hidden />
          <AuthHeading title={t("forgotPassword.checkEmailTitle")} subtitle={t("forgotPassword.checkEmailBody")} />
          <ResendMail resend={() => sendResetMail(submittedEmail)} onChangeAddress={() => setSubmittedEmail(null)} />
          <AuthSwitch href={signInHref} action={t("forgotPassword.backToSignIn")} />
        </AuthPane>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout reversed={true} variant="recover">
      <AuthPane>
        <AuthHeading title={t("forgotPassword.title")} subtitle={t("forgotPassword.subtitle")} />

          <Form {...form}>
            <form
              onSubmit={form.handleSubmit(onSubmit)}
              className="space-y-4"
              noValidate
            >
              <FormField
                control={form.control}
                name="Email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("common.email")}</FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        placeholder={t("common.emailPlaceholder")}
                        autoComplete="email"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormError message={formError} />

              <Button
                type="submit"
                className="w-full"
                disabled={isSubmitting}
                busy={isSubmitting}
                busyLabel={t("common.busy.sending")}
              >
                {t("forgotPassword.submit")}
              </Button>
            </form>
          </Form>

        <AuthSwitch href={signInHref} action={t("forgotPassword.backToSignIn")} />
      </AuthPane>
    </AuthLayout>
  )
}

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
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { FormError, reportFieldOrFormError } from "@/components/ui/form-error"
import { CircleAlert } from "lucide-react"
import { MailPicture } from "@ui/state-pictures/StatePicture"
import { AuthLayout } from "./AuthLayout"
import { keepTypedEmail, typedEmail } from "@/lib/typedEmail"
import { useOneShotParam } from "@/lib/useOneShotParam"
import { useUrlParams } from "@/lib/useUrlParams"
import { useGuestOnly } from "@/lib/useGuestOnly"
import { AuthDivider, AuthHeading, AuthPane, AuthSwitch, GoogleIcon } from "./parts"
import { apiPost } from "@/api/client"
import { ResendMail, CaptchaError } from "./ResendMail"
import { googleHint, googleStartUrl } from "@/lib/googleStart"
import { useT, useTextState } from "@/i18n/useT"

// ---------------------------------------------------------------------------
// Zod schema — mirrors the daemon's JSON body (Email only for registration)
// ---------------------------------------------------------------------------
const RegisterSchema = z.object({
  Email: z.string().email({ message: "validation.invalidEmail" }),
})

type RegisterValues = z.infer<typeof RegisterSchema>

// Emphasize the address while allowing long addresses to fit narrow screens.
function withEmail(template: string, email: string) {
  const [before, after = ""] = template.split("{email}")
  return (
    <>
      {before}
      <b className="break-all font-medium text-ink">{email}</b>
      {after}
    </>
  )
}

// ---------------------------------------------------------------------------
// The form renders at once; return_to and the Google flag come from the URL on the client, and a signed-in visitor
// is redirected when `/me` answers.
// ---------------------------------------------------------------------------
export function SignUpScreen() {
  const t = useT()
  const params = useUrlParams()
  const returnTo = params?.get("return_to") ?? ""
  const [googleError, clearGoogleError] = useOneShotParam("google_error", params)
  useGuestOnly(params !== null, returnTo || undefined)

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null)
  const [formError, setFormError] = useTextState()

  const form = useForm<RegisterValues>({
    resolver: zodResolver(RegisterSchema),
    mode: "onTouched",
    defaultValues: { Email: typedEmail() },
  })
  // Kept as it changes: the next entry page renders before this one is gone.
  useEffect(() => {
    // only what the person typed: an address filled in by the page (a hint, the last sign-in) is filled in again there
    const subscription = form.watch((values, { type }) => { if (type === "change") keepTypedEmail(values.Email ?? "") })
    return () => subscription.unsubscribe()
  }, [form])

  const onSubmit: SubmitHandler<RegisterValues> = async (data) => {
    clearGoogleError()
    setFormError(null)
    setIsSubmitting(true)

    try {
      try {
        await sendSignUpMail(data.Email)
      } catch (err) {
        if (err instanceof CaptchaError) { setFormError(() => t(err.message)); return }
        throw err
      }
      // Show "check your email" confirmation — no redirect.
      setSubmittedEmail(data.Email)
      return
    } catch (err) {
      // Localized by the error's stable code; falls back to a generic message.
      reportFieldOrFormError(err, setFormError, form.setError, { 20426: "Email" })
    } finally {
      setIsSubmitting(false)
    }
  }

  // The mail with the setup link; the same request again is "Send again" (the backend limits the pace).
  const sendSignUpMail = async (email: string) => {
    // The bot check is mandatory on the backend. Always obtain a token (provider none yields a fixed one).
    let recaptchaToken: string | undefined
    try {
      recaptchaToken = await executeCaptcha("signUp")
    } catch {
      throw new CaptchaError("error.captcha")
    }
    const body: Record<string, string> = { Email: email }
    if (recaptchaToken) body.RecaptchaToken = recaptchaToken
    // Carried into the emailed setup link (backend validates it) so the user
    // lands back where they came from after finishing registration.
    if (returnTo) body.Redirect = returnTo
    // Route through the API client so the request hits api.<domain> (absolute BASE_URL) with credentials.
    // required:false keeps a 401 as a thrown ApiError instead of a sign-in redirect (sign-up is anon).
    await apiPost("/api/auth/sign-up", body, undefined, { required: false })
  }

  // Build /sign-in link preserving return_to if present
  const signInHref = returnTo
    ? `/sign-in?return_to=${encodeURIComponent(returnTo)}`
    : "/sign-in"

  // ---------------------------------------------------------------------------
  // Success state: replace the form with a "check your email" confirmation card
  // ---------------------------------------------------------------------------
  if (submittedEmail !== null) {
    return (
      <AuthLayout reversed={true} variant="signup">
        <AuthPane state>
          <MailPicture />
          <AuthHeading
            title={t("register.checkEmailTitle")}
            subtitle={withEmail(t("register.checkEmailBody"), submittedEmail)}
          />
          <ResendMail resend={() => sendSignUpMail(submittedEmail)} onChangeAddress={() => setSubmittedEmail(null)} />
          <AuthSwitch text={t("register.haveAccount")} href={signInHref} action={t("register.signIn")} />
        </AuthPane>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout reversed={true} variant="signup">
      <AuthPane>
        <AuthHeading title={t("register.title")} />

          {/* What Google answered stands in one place, above its button. An unknown address is no error: the next step is that button. */}
          {googleError === "not_registered" && (
            <Alert>
              <CircleAlert />
              <AlertTitle>{t("signUp.googleNotRegisteredTitle")}</AlertTitle>
              <AlertDescription>{t("signUp.googleNotRegistered", { button: t("register.continueWithGoogle") })}</AlertDescription>
            </Alert>
          )}

          {googleError === "email_not_verified" && (
            <Alert variant="destructive">
              <AlertDescription>{t("signUp.googleEmailNotVerified")}</AlertDescription>
            </Alert>
          )}

          {googleError === "failed" && (
            <Alert variant="destructive">
              <AlertDescription>{t("signUp.googleFailed")}</AlertDescription>
            </Alert>
          )}

          {/* Google registration — plain navigation; distinct from sign-in's /api/auth/google.
              return_to is carried through Google and /setup. An already-linked
              Google account is signed in directly by the backend. */}
          <Button
            variant="outline"
            className="w-full"
            type="button"
            onClick={() => {
              // The address typed in the form preselects that Google account.
              window.location.href = googleStartUrl("/api/auth/google/register", {
                returnTo,
                loginHint: googleHint(form.getValues("Email"), params?.get("login_hint")),
              })
            }}
          >
            <GoogleIcon />
            {t("register.continueWithGoogle")}
          </Button>

          <AuthDivider label={t("register.orWithEmail")} />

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
                    <FormLabel required>{t("common.email")}</FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        required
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
                {t("register.submit")}
              </Button>
            </form>
          </Form>

        <AuthSwitch text={t("register.haveAccount")} href={signInHref} action={t("register.signIn")} />
      </AuthPane>
    </AuthLayout>
  )
}

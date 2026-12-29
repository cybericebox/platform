"use client"

import { useRouter } from "next/navigation"
import { functionalAllowed } from "@/lib/consent"
import React, { useEffect, useRef, useState } from "react"
import Link from "next/link"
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
import { PasswordInput } from "@/components/ui/password-input"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { FormError, reportFieldOrFormError } from "@/components/ui/form-error"
import { AuthLayout } from "./AuthLayout"
import { keepTypedEmail, typedEmail } from "@/lib/typedEmail"
import { useOneShotParam } from "@/lib/useOneShotParam"
import { useUrlParams } from "@/lib/useUrlParams"
import { useGuestOnly } from "@/lib/useGuestOnly"
import { AuthDivider, AuthHeading, AuthPane, AuthSwitch, GoogleIcon, authLinkClass, inlineLinkClass } from "./parts"
import { safeReturnTo } from "@/lib/auth"
import { ApiError, apiDelete, apiGet, apiPost } from "@/api/client"
import { googleHint, googleStartUrl } from "@/lib/googleStart"
import { signInWithPasskey } from "@/api/passkeySignIn"
import { afterSignInUrl, secondStepPath, type FirstStepResult } from "@/api/secondFactor"
import { conditionalPasskeysAvailable, isPasskeyDismissed, passkeysSupported } from "@/lib/passkey"
import { localizedError } from "@/i18n/apiError"
import { KeyRound } from "lucide-react"
import { useT, useTextState } from "@/i18n/useT"

// ---------------------------------------------------------------------------
// Zod schema — mirrors the daemon's JSON body (Email, Password)
// ---------------------------------------------------------------------------
const SignInSchema = z.object({
  Email: z.string().email({ message: "validation.invalidEmail" }),
  Password: z.string().min(1, { message: "validation.required" }),
})

type SignInValues = z.infer<typeof SignInSchema>

// ---------------------------------------------------------------------------
// The form renders at once (heading and fields are in the static HTML); the return_to and Google flag come from the
// URL on the client, and a signed-in visitor is redirected when `/me` answers.
// ---------------------------------------------------------------------------
export function SignInScreen() {
  const router = useRouter()
  const t = useT()
  const params = useUrlParams()
  const returnTo = params?.get("return_to") ?? ""
  // reauth=1: a signed-in person signs in again (a lost second factor), so the form stays.
  useGuestOnly(params !== null && params.get("reauth") !== "1", returnTo || undefined)

  const [isSubmitting, setIsSubmitting] = useState(false)

  const [formError, setFormError] = useTextState()
  // Refused credentials may also mean an unfinished registration: the way to its letter stands under the error. It is
  // the same for every refused address, so it says nothing about an account.
  const [refused, setRefused] = useState(false)

  const [googleError, clearGoogleError] = useOneShotParam("google_error", params)
  // The sign-out menu item lands here with ?signed_out=1: a short notice, gone on the first edit of the form.
  const [signedOut, clearSignedOut] = useOneShotParam("signed_out", params)

  // Passkeys: the button appears when the browser supports them (known only on the client); where the autofill can
  // offer them, a conditional ceremony waits behind the email field and the button's modal ceremony replaces it.
  const [passkeyReady, setPasskeyReady] = useState(false)
  const [passkeyBusy, setPasskeyBusy] = useState(false)
  const conditionalRef = useRef<AbortController | null>(null)
  const finishPasskey = async (redirectUrl: string) => {
    // The button stays busy while the browser navigates: a second click would open a second session.
    // A super administrator without a second factor goes to the enrolment screen first.
    window.location.assign(await afterSignInUrl(redirectUrl || safeReturnTo(returnTo || undefined)))
  }
  useEffect(() => {
    if (params === null || !passkeysSupported()) return
    setPasskeyReady(true)
    const controller = new AbortController()
    conditionalRef.current = controller
    void conditionalPasskeysAvailable().then(async (available) => {
      if (!available || controller.signal.aborted) return
      // Opportunistic: nothing is shown unless the person actually used a key and the backend refused it.
      let used = false
      try {
        await finishPasskey(await signInWithPasskey({ returnTo: returnTo || undefined, conditional: true, signal: controller.signal, onAssertion: () => { used = true } }))
      } catch (err) {
        if (used && !controller.signal.aborted) setFormError(() => localizedError(err))
      }
    })
    return () => controller.abort()
    // eslint-disable-next-line @eslint-react/exhaustive-deps
  }, [params === null])

  const onPasskey = async () => {
    conditionalRef.current?.abort()
    clearGoogleError()
    clearSignedOut()
    setFormError(null)
    setPasskeyBusy(true)
    try {
      await finishPasskey(await signInWithPasskey({ returnTo: returnTo || undefined }))
    } catch (err) {
      if (!isPasskeyDismissed(err)) setFormError(() => localizedError(err))
      setPasskeyBusy(false)
    }
  }

  const form = useForm<SignInValues>({
    resolver: zodResolver(SignInSchema),
    mode: "onSubmit",
    defaultValues: { Email: typedEmail(), Password: "" },
  })
  // Kept as it changes: the next entry page renders before this one is gone.
  useEffect(() => {
    // only what the person typed: an address filled in by the page (a hint, the last sign-in) is filled in again there
    const subscription = form.watch((values, { type }) => { if (type === "change") keepTypedEmail(values.Email ?? "") })
    return () => subscription.unsubscribe()
  }, [form])

  // A caller that knows the address (an invitation) passes ?login_hint=: it fills the field and preselects the
  // Google account.
  const callerHint = params?.get("login_hint") ?? null
  useEffect(() => {
    const hint = googleHint(undefined, callerHint)
    if (hint && !form.getValues("Email")) form.setValue("Email", hint)
  }, [callerHint, form])

  // The last address that signed in on this browser (an HttpOnly cookie the page cannot read): the form is already on
  // screen, the field fills in when the answer comes (no loader, no blink). An address from the caller (login_hint) or
  // already typed wins; a failed answer just leaves the field empty. PROVISIONAL contract: GET → { Email } | empty.
  const [lastEmail, setLastEmail] = useState<string | null>(null)
  useEffect(() => {
    // the last address is functional: nothing to ask for without functional consent
    if (params === null || !functionalAllowed()) return
    let cancelled = false
    apiGet<{ Email?: string } | null>("/api/auth/last-email", undefined, { required: false })
      .then((data) => {
        const email = data?.Email?.trim()
        if (cancelled || !email || callerHint || form.getValues("Email")) return
        form.setValue("Email", email)
        setLastEmail(email)
      })
      .catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line @eslint-react/exhaustive-deps
  }, [params === null])
  const chooseOtherAddress = () => {
    setLastEmail(null)
    form.setValue("Email", "")
    form.setFocus("Email")
    apiDelete("/api/auth/last-email", undefined, undefined, undefined).catch(() => {})
  }

  const onSubmit: SubmitHandler<SignInValues> = async (data) => {
    clearGoogleError()
    clearSignedOut()
    setFormError(null)
    setRefused(false)
    setIsSubmitting(true)

    try {
      // The bot check is mandatory on the backend. Always obtain a token (provider none yields a fixed one).
      let recaptchaToken: string | undefined
      try {
        recaptchaToken = await executeCaptcha("signIn")
      } catch {
        setFormError(() => t("error.captcha"))
        setIsSubmitting(false)
        return
      }

      const body: Record<string, string> = {
        Email: data.Email,
        Password: data.Password,
      }
      if (recaptchaToken) {
        body.RecaptchaToken = recaptchaToken
      }
      // Post-login target. The backend validates it (IsTrustedRedirect) and
      // falls back to id/profile when it is missing or untrusted.
      if (returnTo) {
        body.Redirect = returnTo
      }

      // The backend returns 200 JSON { Status, Data: { RedirectURL } }.
      // apiPost unwraps the envelope and throws ApiError on 4xx.
      // We perform a top-level navigation to RedirectURL.
      // required:false — a 401 here means "credentials rejected", which must be
      // shown inline. Without it the client would treat the 401 as "not signed
      // in" and redirect to this very page, swallowing the error.
      const { RedirectURL, SecondStep } = await apiPost<FirstStepResult>(
        "/api/auth/sign-in",
        body,
        undefined,
        { required: false }
      )

      // The button stays busy while the browser navigates: a second click would open a second session.
      if (SecondStep) {
        router.push(secondStepPath(returnTo || undefined))
        return
      }
      window.location.assign(await afterSignInUrl(RedirectURL || safeReturnTo(returnTo || undefined)))
    } catch (err) {
      // Localized by the error's stable code (Status.Code), not the English message.
      reportFieldOrFormError(err, setFormError, form.setError, { 20426: "Email" })
      setRefused(err instanceof ApiError && err.status === 401)
      setIsSubmitting(false)
    }
  }

  // Build the /sign-up and /forgot-password links preserving return_to if present
  const returnQuery = returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : ""
  const registerHref = `/sign-up${returnQuery}`

  return (
    <AuthLayout reversed={false} variant="signin">
      <AuthPane>
        <AuthHeading title={t("signIn.title")} subtitle={t("signIn.subtitle")} />

          {/* Google sign-in — plain navigation; the daemon redirects the browser
              to the Google consent page and back to return_to (validated there).
              Errors surface on the callback redirect (?google_error=failed or
              already_registered here, not_registered goes to /sign-up). */}
          <Button
            variant="outline"
            className="w-full"
            type="button"
            onClick={() => {
              window.location.href = googleStartUrl("/api/auth/google", {
                returnTo,
                loginHint: googleHint(form.getValues("Email"), callerHint),
              })
            }}
          >
            <GoogleIcon />
            {t("signIn.continueWithGoogle")}
          </Button>

          {passkeyReady && (
            <Button
              variant="outline"
              className="w-full"
              type="button"
              busy={passkeyBusy}
              busyLabel={t("common.busy.signingIn")}
              onClick={() => void onPasskey()}
            >
              <KeyRound aria-hidden="true" />
              {t("signIn.withPasskey")}
            </Button>
          )}

          <AuthDivider label={t("signIn.orWithEmail")} />

          {signedOut && (
            <Alert>
              <AlertDescription>{t("signedOut.notice")}</AlertDescription>
            </Alert>
          )}

          {googleError === "failed" && (
            <Alert variant="destructive">
              <AlertDescription>{t("signIn.googleFailed")}</AlertDescription>
            </Alert>
          )}

          {/* register-with-Google for an email that already has an account
              (Google not linked yet): sign in, then link Google in the profile */}
          {googleError === "other_google" && (
            <Alert variant="destructive">
              <AlertDescription>{t("signIn.otherGoogle")}</AlertDescription>
            </Alert>
          )}

          {googleError === "blocked" && (
            <Alert variant="destructive">
              <AlertDescription>{t("signIn.googleBlocked")}</AlertDescription>
            </Alert>
          )}

          {googleError === "already_registered" && (
            <Alert>
              <AlertDescription>{t("signIn.googleAlreadyRegistered")}</AlertDescription>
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
                    <FormLabel>{t("common.email")}</FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        placeholder={t("common.emailPlaceholder")}
                        autoComplete="email webauthn"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                    {lastEmail && field.value === lastEmail && (
                      <p className="text-xs text-dim">
                        {t("signIn.notYou")}{" "}
                        <button type="button" className={inlineLinkClass} onClick={chooseOtherAddress}>
                          {t("signIn.useOtherAddress")}
                        </button>
                      </p>
                    )}
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="Password"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center justify-between">
                      <FormLabel>{t("common.password")}</FormLabel>
                      <Link href={`/forgot-password${returnQuery}`} className={authLinkClass}>
                        {t("signIn.forgotPassword")}
                      </Link>
                    </div>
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

              <FormError message={formError} />
              {refused && (
                <p className="text-xs text-dim">
                  {t("signIn.unfinished")}{" "}
                  <Link href={registerHref} className={inlineLinkClass}>{t("signIn.sendSetupLink")}</Link>
                </p>
              )}

              <Button
                type="submit"
                className="w-full"
                disabled={isSubmitting}
                busy={isSubmitting}
                busyLabel={t("common.busy.signingIn")}
              >
                {t("signIn.submit")}
              </Button>
            </form>
          </Form>

        <AuthSwitch text={t("signIn.noAccount")} href={registerHref} action={t("signIn.createAccount")} />
      </AuthPane>
    </AuthLayout>
  )
}

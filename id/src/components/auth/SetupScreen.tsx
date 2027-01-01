"use client"
import { DeadLinkPicture } from "@ui/state-pictures/StatePicture"

import { useRouter } from "next/navigation"
import { appPath } from "@/lib/language"
import React, { useId, useState, useEffect, useRef, useMemo } from "react"
import { useForm, type SubmitHandler } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"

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
import { Alert, AlertDescription } from "@/components/ui/alert"
import { FormError, reportFieldOrFormError } from "@/components/ui/form-error"
import { Checkbox } from "@/components/ui/checkbox"
import { Check } from "lucide-react"
import { PasswordInput } from "@/components/ui/password-input"
import { PasswordStrength } from "@/components/ui/password-strength"
import { usePasswordPolicy } from "@/lib/passwordPolicy"
import { LoadingArea } from "@/components/ui/spinner"
import { ErrorFrame } from "@/components/ErrorFrame"
import { ErrorScreen } from "@/components/ErrorPage"
import { AuthLayout } from "./AuthLayout"
import { DEAD_LINK_PANEL } from "./AuthSidePanel"
import { useOneShotParam } from "@/lib/useOneShotParam"
import { useUrlParams } from "@/lib/useUrlParams"
import { forgetUrlToken, useUrlToken } from "@/lib/useUrlToken"
import { shownDocuments } from "@/lib/settings"
import { AuthDivider, AuthHeading, AuthPane, AuthSwitch, GoogleIcon, inlineLinkClass } from "./parts"

import { apiPost, apiUrl } from "@/api/client"
import { localizedError } from "@/i18n/apiError"
import { afterSignInUrl, secondStepPath, type FirstStepResult } from "@/api/secondFactor"
import { setupDraftKey } from "@/lib/storageKeys"
import { buildSetupSchema, type SetupValues } from "./setupSchema"
import { useT, useTextState } from "@/i18n/useT"

// ---------------------------------------------------------------------------
// Setup info returned by GET /api/auth/setup?token=<token>
// ---------------------------------------------------------------------------
interface SetupInfo {
  Email: string
  FirstName: string
  LastName: string
  HasProvider: boolean
}

// ---------------------------------------------------------------------------
// Draft persistence (sessionStorage) — survives the Google-link full redirect.
// Only non-secret fields; passwords are never written to web storage.
// ---------------------------------------------------------------------------
interface SetupDraft {
  FirstName?: string
  LastName?: string
  AcceptTos?: boolean
}

function readDraft(key: string): SetupDraft | null {
  if (!key || typeof window === "undefined") return null
  try {
    const raw = window.sessionStorage.getItem(key)
    return raw ? (JSON.parse(raw) as SetupDraft) : null
  } catch {
    return null
  }
}

function writeDraft(key: string, draft: SetupDraft) {
  if (!key || typeof window === "undefined") return
  try {
    // necessary storage: the person typed this text, so it does not depend on the cookie choice
    window.sessionStorage.setItem(key, JSON.stringify(draft))
  } catch {
    // storage full / disabled — non-fatal, drafting is best-effort
  }
}

function clearDraft(key: string) {
  if (!key || typeof window === "undefined") return
  try {
    window.sessionStorage.removeItem(key)
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Error state card
// ---------------------------------------------------------------------------
function ErrorCard({
  title,
  description,
}: {
  title: string
  description: string
}) {
  const t = useT()
  return (
    <AuthLayout reversed={true} variant={DEAD_LINK_PANEL}>
      <AuthPane state>
        <DeadLinkPicture />
        <AuthHeading title={title} subtitle={description} />
        <AuthSwitch text={t("register.haveAccount")} href="/sign-in" action={t("common.signIn")} />
        <AuthSwitch href="/sign-up" action={t("setup.startOver")} />
      </AuthPane>
    </AuthLayout>
  )
}

// The letter opened again after the registration.
function RegisteredCard({ returnTo }: { returnTo: string }) {
  const t = useT()
  const router = useRouter()
  const query = returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : ""
  return (
    <AuthLayout reversed={true} variant={DEAD_LINK_PANEL}>
      <AuthPane>
        <AuthHeading title={t("setup.alreadyTitle")} />
        <Button className="w-full" onClick={() => router.push(`/sign-in${query}`)}>{t("common.signIn")}</Button>
      </AuthPane>
    </AuthLayout>
  )
}

// A link that ran out or was replaced: a new one goes to the address the old one was sent to.
function DeadLinkCard({ token, returnTo }: { token: string; returnTo: string }) {
  const t = useT()
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle")
  const [formError, setFormError] = useTextState()
  const send = async () => {
    setFormError(null)
    setState("sending")
    try {
      await apiPost("/api/auth/setup/resend", { Token: token, Redirect: returnTo }, undefined, { required: false })
      setState("sent")
    } catch (err) {
      setFormError(() => localizedError(err))
      setState("idle")
    }
  }
  return (
    <AuthLayout reversed={true} variant={DEAD_LINK_PANEL}>
      <AuthPane state>
        <DeadLinkPicture />
        <AuthHeading title={t("setup.invalidToken")} />
        <FormError message={formError} />
        {state === "sent"
          ? <p role="status" className="text-sm text-ink">{t("setup.newSent")}</p>
          : <Button className="w-full" busy={state === "sending"} busyLabel={t("common.busy.sending")} onClick={() => void send()}>{t("setup.sendNew")}</Button>}
        <AuthSwitch text={t("register.haveAccount")} href="/sign-in" action={t("common.signIn")} />
      </AuthPane>
    </AuthLayout>
  )
}

// ---------------------------------------------------------------------------
// The invite token comes from the URL on the client (params is null until then): the layout is in the static HTML,
// the form block shows the crest loader while the token is read and the invite is fetched.
// ---------------------------------------------------------------------------
export function SetupScreen() {
  const router = useRouter()
  const t = useT()
  const params = useUrlParams()
  // The token leaves the address once read (useUrlToken); the tab keeps it for a reload.
  const token = useUrlToken(params) ?? ""
  const [linkError] = useOneShotParam("error", params)
  // Post-registration landing, carried from sign-up / Google (validated by the backend).
  const returnTo = params?.get("return_to") ?? ""

  // The documents are the Terms and the Privacy Policy (NEXT_PUBLIC_TERMS_URL, NEXT_PUBLIC_PRIVACY_URL). Each label variant carries {terms} and/or
  // {privacy}; each placeholder becomes a link to its document. All three variants are in the markup and src/styles/cfg.css shows the one that matches the
  // settings (none when neither document is set), so nothing is decided while rendering.
  const termsLink = (
    <a href={process.env.NEXT_PUBLIC_TERMS_URL} target="_blank" rel="noopener noreferrer" className={inlineLinkClass}>{t("setup.tosLink")}</a>
  )
  const privacyLink = (
    <a href={process.env.NEXT_PUBLIC_PRIVACY_URL} target="_blank" rel="noopener noreferrer" className={inlineLinkClass}>{t("setup.privacyLink")}</a>
  )
  const consentLabel = (key: string) =>
    t(key)
      .split(/(\{terms\}|\{privacy\})/)
      .map((part) =>
        part === "{terms}" ? <React.Fragment key="terms">{termsLink}</React.Fragment>
        : part === "{privacy}" ? <React.Fragment key="privacy">{privacyLink}</React.Fragment>
        : part,
      )

  // Draft persistence: linking Google does a full-page redirect that wipes the
  // form. Persist the non-secret fields to sessionStorage (per-tab, cleared on
  // close) keyed by token, so they're restored when the user returns. Passwords
  // are intentionally NOT persisted (avoid writing secrets to web storage).
  const draftKey = token ? setupDraftKey(token) : ""

  // Fetch state
  const [setupInfo, setSetupInfo] = useState<SetupInfo | null>(null)
  const [linkDead, setLinkDead] = useState(false)
  const [isFetching, setIsFetching] = useState(true)
  // Server/network failure while loading the invite (not an invalid link): full-page ErrorScreen with retry.
  const [loadFailure, setLoadFailure] = useState<{ error: unknown } | null>(null)
  const [attempt, setAttempt] = useState(0)

  // Submit state
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formError, setFormError] = useTextState()
  const [isLeaving, setIsLeaving] = useState(false)
  // The account behind the link is registered already: the page offers the sign-in.
  const [registered, setRegistered] = useState(false)

  // Derived: whether Google is currently linked (may update after page reload post-link)
  const hasGoogle = setupInfo?.HasProvider ?? false

  // Keep a stable mutable ref for hasGoogle so the schema closure can always
  // read the current value without being rebuilt on every render.
  const hasGoogleRef = useRef(hasGoogle)
  useEffect(() => {
    hasGoogleRef.current = hasGoogle
  }, [hasGoogle])

  // Build schema once; its superRefine reads hasGoogleRef at validation time.
  const policy = usePasswordPolicy()
  const policyRef = useRef(policy)
  useEffect(() => {
    policyRef.current = policy
  }, [policy])

  // eslint-disable-next-line @eslint-react/exhaustive-deps
  const schema = useMemo(() => buildSetupSchema(hasGoogleRef, policyRef), [])

  const strengthId = useId()
  const passwordMsgId = useId()
  const form = useForm<SetupValues>({
    resolver: zodResolver(schema),
    mode: "onTouched",
    defaultValues: {
      FirstName: "",
      LastName: "",
      Password: "",
      ConfirmPassword: "",
      AcceptTos: false,
    },
  })

  // The confirmation is required whenever a password is required or typed.
  const confirmRequired = !hasGoogle || Boolean(form.watch("Password"))

  // ---------------------------------------------------------------------------
  // Fetch setup info on mount (or when token changes)
  // ---------------------------------------------------------------------------
  // the URL being known, not the params object: dropping the token from the address must not fetch again
  const urlKnown = params !== null
  useEffect(() => {
    if (!urlKnown) return
    if (!token) {
      setIsFetching(false)
      return
    }

    let cancelled = false

    async function fetchSetupInfo() {
      try {
        const res = await fetch(
          apiUrl(`/api/auth/setup?token=${encodeURIComponent(token)}`),
          {
            method: "GET",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
          }
        )

        if (cancelled) return

        if (res.status >= 500) {
          setLoadFailure({ error: { status: res.status } })
          setIsFetching(false)
          return
        }

        if (!res.ok) {
          // 20406 = registration already completed → say so; anything else is an
          // invalid/expired link (generic, anti-enumeration).
          const env = await res.json().catch(() => null)
          const code = env?.Status?.Code
          setRegistered(code === 20406)
          setLinkDead(true)
          setIsFetching(false)
          return
        }

        // Backend wraps the payload in { Status, Data }; unwrap it.
        const envelope = await res.json()
        const data: SetupInfo = (envelope?.Data ?? envelope) as SetupInfo

        if (!cancelled) {
          setSetupInfo(data)
          // Restore a saved draft (e.g. after the Google-link redirect): what the user typed wins; an empty field
          // takes the server's prefill (the invitation's name, or Google's after the link). Passwords are never persisted.
          const draft = readDraft(draftKey)
          form.reset({
            FirstName: draft?.FirstName || data.FirstName || "",
            LastName: draft?.LastName || data.LastName || "",
            Password: "",
            ConfirmPassword: "",
            AcceptTos: draft?.AcceptTos ?? false,
          })
          setIsFetching(false)
        }
      } catch (err) {
        if (!cancelled) {
          setLoadFailure({ error: err })
          setIsFetching(false)
        }
      }
    }

    fetchSetupInfo()
    return () => {
      cancelled = true
    }
  }, [urlKnown, token, attempt]) // eslint-disable-line @eslint-react/exhaustive-deps

  // ---------------------------------------------------------------------------
  // Persist non-secret fields to sessionStorage as they change, so the form
  // survives the full-page Google-link redirect.
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!draftKey) return
    const sub = form.watch((values) => {
      writeDraft(draftKey, {
        FirstName: values.FirstName,
        LastName: values.LastName,
        AcceptTos: values.AcceptTos,
      })
    })
    return () => sub.unsubscribe()
  }, [draftKey, form])

  // ---------------------------------------------------------------------------
  // Submit handler
  // ---------------------------------------------------------------------------
  const onSubmit: SubmitHandler<SetupValues> = async (data) => {
    setFormError(null)
    setIsSubmitting(true)

    try {
      const body: Record<string, unknown> = {
        Token: token,
        FirstName: data.FirstName,
        LastName: data.LastName,
        Password: data.Password,
        // exactly the documents the page shows (none when neither is set), read from <html> like the validation does
        AcceptedDocuments: shownDocuments(),
      }
      if (returnTo) body.Redirect = returnTo

      // The backend now returns 200 JSON { Status, Data: { RedirectURL } } instead
      // of a 307 redirect. apiPost unwraps the envelope and throws ApiError on 4xx
      // (with ApiError.message = envelope Status.Message, handled in the catch below).
      // Top-level navigation to RedirectURL is NOT CORS-restricted; the callback
      // plants the per-subdomain local token and redirects to the final page.
      // required:false — a 401 here (invalid/expired setup token) must surface
      // inline. Without it the client treats the 401 as "not signed in" and
      // redirects to sign-in, swallowing the error mid-registration.
      const { RedirectURL, SecondStep } = await apiPost<FirstStepResult>(
        "/api/auth/setup",
        body,
        undefined,
        { required: false }
      )

      clearDraft(draftKey) // registration complete — drop the saved draft
      forgetUrlToken()
      // The button stays busy while the browser navigates, so a second click cannot submit the used token again.
      if (SecondStep) {
        router.push(secondStepPath(returnTo || undefined))
      } else if (RedirectURL) {
        // A super administrator (the setup link of the first account) must enrol a second factor before anything else.
        window.location.assign(await afterSignInUrl(RedirectURL))
      } else {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Reload after setup so the new authentication state is read from storage.
        window.location.assign(appPath("/profile/"))
      }
    } catch (err) {
      // 20407 (the required documents are not covered) is a mismatch between the site's settings and the backend's, not a field the person can fix: it stays a form error.
      reportFieldOrFormError(err, setFormError, form.setError, { 20409: "Password" })
      setIsSubmitting(false)
    }
  }

  // ---------------------------------------------------------------------------
  // Google: the documents first, then away; the return finishes the registration.
  // ---------------------------------------------------------------------------
  const continueWithGoogle = async () => {
    setFormError(null)
    const shown = shownDocuments()
    if (shown.length > 0 && !form.getValues("AcceptTos")) {
      form.setError("AcceptTos", { message: shown.length === 1 && shown[0] === "privacy" ? "validation.policyRequired" : "validation.tosRequired" }, { shouldFocus: true })
      return
    }
    setIsLeaving(true)
    try {
      const { Url } = await apiPost<{ Url: string }>("/api/auth/setup/google", { Token: token, AcceptedDocuments: shown, Redirect: returnTo }, undefined, { required: false })
      window.location.assign(Url)
    } catch (err) {
      reportFieldOrFormError(err, setFormError, form.setError, {})
      setIsLeaving(false)
    }
  }

  // ---------------------------------------------------------------------------
  // Guard: no token in URL
  // ---------------------------------------------------------------------------
  if (params !== null && !token) {
    return (
      <ErrorCard
        title={t("setup.missingToken")}
        description={t("setup.missingTokenDescription")}
      />
    )
  }

  // ---------------------------------------------------------------------------
  // Loading state
  // ---------------------------------------------------------------------------
  if (params === null || isFetching) {
    return (
      <AuthLayout reversed={true} variant="setup">
        <AuthPane>
          <LoadingArea className="min-h-64" />
        </AuthPane>
      </AuthLayout>
    )
  }

  if (loadFailure) {
    return <ErrorFrame><ErrorScreen mode="frame" error={loadFailure.error} onRetry={() => { setLoadFailure(null); setIsFetching(true); setAttempt((n) => n + 1) }} /></ErrorFrame>
  }

  // ---------------------------------------------------------------------------
  // Fetch error state (invalid / expired / already-completed token)
  // ---------------------------------------------------------------------------
  if (registered) {
    return <RegisteredCard returnTo={returnTo} />
  }
  if (linkDead || !setupInfo) {
    return <DeadLinkCard token={token} returnTo={returnTo} />
  }

  // ---------------------------------------------------------------------------
  // Render form
  // ---------------------------------------------------------------------------
  return (
    <AuthLayout reversed={true} variant="setup">
      <AuthPane>
        <AuthHeading title={t("setup.title")} />

          {/* Link-Google error banner (returned after failed OAuth link attempt) */}
          {linkError === "other_google" && (
            <Alert variant="destructive">
              <AlertDescription>{t("setup.otherGoogle")}</AlertDescription>
            </Alert>
          )}

          {linkError === "link_failed" && (
            <Alert variant="destructive">
              <AlertDescription>{t("setup.linkFailed")}</AlertDescription>
            </Alert>
          )}

          {/* Submit error banner */}

          <Form {...form}>
            <form method="post"
              onSubmit={form.handleSubmit(onSubmit)}
              className="space-y-4"
              noValidate
            >
              {/* Email — read-only / locked */}
              <div className="space-y-1">
                <label htmlFor="setup-email" className="block text-sm font-medium leading-[1.35] text-ink">
                  {t("setup.email")}
                </label>
                <Input
                  id="setup-email"
                  type="email"
                  value={setupInfo.Email}
                  readOnly
                  autoComplete="username"
                />
              </div>

              {/* Consent to the Terms and/or the Privacy Policy: shown when either document is set */}
              <FormField
                control={form.control}
                name="AcceptTos"
                render={({ field }) => (
                  <FormItem className="cfg-consent-row">
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        name={field.name}
                        ref={field.ref}
                        required
                        label={
                          <span>
                            <span className="cfg-v-both">{consentLabel("setup.tosAccept")}</span>
                            <span className="cfg-v-terms">{consentLabel("setup.tosAcceptTermsOnly")}</span>
                            <span className="cfg-v-policy">{consentLabel("setup.tosAcceptPolicyOnly")}</span>
                          </span>
                        }
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Google first: it finishes the registration at once, so the documents are accepted above it */}
              {hasGoogle ? (
                <div className="flex h-8 pointer-coarse:h-11 items-center gap-2 rounded-md border border-line bg-surface px-3 text-sm text-ink">
                  <GoogleIcon />
                  <span className="flex-1">{t("setup.googleConnected")}</span>
                  <Check size={16} className="text-ok" aria-hidden />
                </div>
              ) : (
                <>
                  <Button
                    variant="outline"
                    type="button"
                    className="w-full"
                    busy={isLeaving}
                    busyLabel={t("common.busy.redirecting")}
                    aria-describedby={linkError === "email_mismatch" ? "setup-google-mismatch" : undefined}
                    onClick={() => void continueWithGoogle()}
                  >
                    <GoogleIcon />
                    {t("setup.continueWithGoogle")}
                  </Button>
                  {/* Google returned an account with another address: only the invited one is taken */}
                  {linkError === "email_mismatch" && (
                    <p id="setup-google-mismatch" role="alert" className="text-sm font-medium text-destructive">
                      {t("setup.googleEmailMismatch", { email: setupInfo.Email })}
                    </p>
                  )}
                  <AuthDivider label={t("setup.orPassword")} />
                </>
              )}

              {/* First name */}
              <FormField
                control={form.control}
                name="FirstName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel required>{t("setup.firstName")}</FormLabel>
                    <FormControl>
                      <Input
                        type="text"
                        required
                        autoComplete="given-name"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Last name */}
              <FormField
                control={form.control}
                name="LastName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel required>{t("setup.lastName")}</FormLabel>
                    <FormControl>
                      <Input
                        type="text"
                        required
                        autoComplete="family-name"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Password */}
              <FormField
                control={form.control}
                name="Password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel required={!hasGoogle}>{t("setup.setPassword")}</FormLabel>
                    <FormControl>
                      <PasswordInput
                        required={!hasGoogle}
                        autoComplete="new-password"
                        {...field}
                        aria-describedby={[field.value ? strengthId : undefined, form.formState.errors.Password && (!field.value || form.formState.errors.Password?.type === "server") ? passwordMsgId : undefined].filter(Boolean).join(" ") || undefined}
                      />
                    </FormControl>
                    {/* with text typed, the strength line names what is missing and describes the field */}
                    <PasswordStrength id={strengthId} value={field.value} policy={policy} />
                    {(!field.value || form.formState.errors.Password?.type === "server") && <FormMessage id={passwordMsgId} />}
                  </FormItem>
                )}
              />

              {/* Confirm password — required whenever a password is (or must be) set */}
              <FormField
                  control={form.control}
                  name="ConfirmPassword"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel required={confirmRequired}>{t("setup.confirmPassword")}</FormLabel>
                      <FormControl>
                        <PasswordInput
                          required={confirmRequired}
                          autoComplete="new-password"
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
                busyLabel={t("common.busy.creatingAccount")}
              >
                {t("setup.submit")}
              </Button>
            </form>
          </Form>

        <AuthSwitch text={t("register.haveAccount")} href="/sign-in" action={t("common.signIn")} />
      </AuthPane>
    </AuthLayout>
  )
}

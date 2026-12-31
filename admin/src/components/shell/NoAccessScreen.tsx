"use client"
import { useT } from "@/i18n/useT"
import { useState } from "react"
import { NoAccessPicture } from "@ui/state-pictures/StatePicture"
import { PageOutline } from "@ui/page-outline/PageOutline"
import { Button } from "@/components/ui/button"
import { apiPost } from "@/api/client"
import { useRole } from "@/lib/useRole"
import { t } from "@/i18n/t"
import { cfg } from "@/lib/settings"
import { SignInRedirect } from "./SignInRedirect"
import { BareShell } from "./BareShell"
import { TopBar } from "./TopBar"
import { signInRedirectTarget } from "@/lib/signInRedirect"

// A page the signed-in account has no rights for (403): the error-screen frame with the
// lock picture, the account, and two ways out: another account (sign out, then sign in
// back to this page) or home (the home button only with NEXT_PUBLIC_MAIN_SITE_URL: without a main site `/` is this very screen).
export function NoAccessScreen({ title = t("auth.noAccess.title") }: { title?: string }) {
  const t = useT()
  const { me } = useRole()
  const [working, setWorking] = useState(false)
  const [failed, setFailed] = useState(false)

  async function switchAccount() {
    setWorking(true)
    setFailed(false)
    try {
      await apiPost("/api/auth/sign-out", {}, undefined, { required: false })
      const target = signInRedirectTarget(window.location.href)
      window.location.replace(target || cfg("main-site-url") || "/")
    } catch {
      setFailed(true)
      setWorking(false)
    }
  }

  // The session ended meanwhile: that is a 401 after all.
  if (!me) return <SignInRedirect />
  return (
    <BareShell bar={<TopBar brand />}>
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center">
        <div role="alert" className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card p-8 text-center">
          <NoAccessPicture />
          <PageOutline kind="shield" />
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground">{t("auth.noAccess.body", { email: me.Email })}</p>
          {failed && <p role="alert" className="text-sm text-destructive">{t("auth.noAccess.failed")}</p>}
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <Button busy={working} busyLabel={t("busy.signingOut")} onClick={() => void switchAccount()}>{t("auth.noAccess.switch")}</Button>
            <Button variant="outline" asChild className="cfg-main-only"><a href={process.env.NEXT_PUBLIC_MAIN_SITE_URL}>{t("auth.noAccess.home")}</a></Button>
          </div>
        </div>
      </div>
    </BareShell>
  )
}

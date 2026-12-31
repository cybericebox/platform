"use client"
import { useT } from "@/i18n/useT"
import { useState } from "react"
import Link from "next/link"
import { NoAccessPicture } from "@ui/state-pictures/StatePicture"
import { PageOutline } from "@ui/page-outline/PageOutline"
import { Button } from "@/components/ui/button"
import { apiPost } from "@/api/client"
import { useRole } from "@/lib/useRole"
import { t } from "@/i18n/t"
import { signInURL } from "@/lib/origins"
import { cfg } from "@/lib/settings"
import { SignInRedirect } from "./SignInRedirect"
import { sweepExpiredDrafts } from "@/lib/pendingExpiry"

// A page the signed-in account has no rights for (403): a card under the top bar with a
// lock picture, the account, and two ways out: another account (sign out, then sign in
// back to this page) or the main site. The main-site button exists only when NEXT_PUBLIC_MAIN_SITE_URL is set (cfg-main-only):
// without it `/` is this very screen. mode="page" is the whole screen (h1); mode="block" is a page of the shell (h2).
export function NoAccessScreen({ title = t("auth.noAccess.title"), mode = "page", back }: { title?: string; mode?: "page" | "block"; /** The way on from a block: where to go instead. */ back?: { href: string; label: string } }) {
  const t = useT()
  const { me } = useRole()
  const [working, setWorking] = useState(false)
  const [failed, setFailed] = useState(false)

  async function switchAccount() {
    setWorking(true)
    setFailed(false)
    sweepExpiredDrafts()
    try {
      await apiPost("/api/auth/sign-out", {}, undefined, { required: false })
      const target = signInURL(window.location.href)
      window.location.replace(target || cfg("main-site-url") || "/")
    } catch {
      setFailed(true)
      setWorking(false)
    }
  }

  // The session ended meanwhile: that is a 401 after all.
  if (!me) return <SignInRedirect />
  // Inside the shell it is the one «no rights» block of every site: the picture, what it is and one line, no card, no
  // account. The menu and the account menu are already the ways out.
  if (mode === "block") return (
    <div role="status" data-no-access className="flex h-full min-h-64 flex-col items-center justify-center gap-3 px-4 py-8 text-center">
      <NoAccessPicture />
      <PageOutline kind="shield" />
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      <p className="max-w-md text-sm text-muted-foreground">{t("auth.noAccess.block")}</p>
      {back && <Button variant="outline" asChild className="mt-2"><Link href={back.href}>{back.label}</Link></Button>}
    </div>
  )
  return (
    <div className="flex flex-1 items-center justify-center">
      <div className="flex w-full max-w-md flex-col">
        <div role="alert" className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card p-8 text-center">
          <NoAccessPicture />
          <PageOutline kind="shield" />
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground">{t("auth.noAccess.body", { email: me.Email })}</p>
          {failed && <p role="alert" className="text-sm text-destructive">{t("auth.noAccess.failed")}</p>}
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <Button busy={working} busyLabel={t("auth.noAccess.switching")} onClick={() => void switchAccount()}>{t("auth.noAccess.switch")}</Button>
            <Button variant="outline" asChild className="cfg-main-only"><a href={process.env.NEXT_PUBLIC_MAIN_SITE_URL}>{t("auth.noAccess.home")}</a></Button>
          </div>
        </div>
      </div>
    </div>
  )
}

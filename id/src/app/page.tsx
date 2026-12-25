"use client"

import { appPath } from "@/lib/language"
import { useEffect } from "react"
import { fetchMe } from "@/lib/auth"

import { PageLoader } from "@/components/ui/spinner"
import { useT } from "@/i18n/useT"

// Root route: a signed-in visitor goes straight to /profile, everyone else (and an unanswered check) to /sign-in.
// This is a client component so the check can run in the static export.
export default function RootPage() {
  const t = useT()
  useEffect(() => {
    let cancelled = false
    fetchMe()
      .then((me) => appPath(me ? "/profile/" : "/sign-in/"))
      .catch(() => appPath("/sign-in/"))
      .then((to) => { if (!cancelled) window.location.replace(to) })
    return () => { cancelled = true }
  }, [])

  // without JavaScript the redirect never runs: a plain link to the sign-in page
  return (
    <>
      <PageLoader />
      <noscript><a href={appPath("/sign-in/")}>{t("common.signIn")}</a></noscript>
    </>
  )
}

"use client"

import { useEffect, useState } from "react"
import { apiGet, mediaUrl } from "@/api/client"
import { COOKIE_POLICY_HREF } from "@/components/CookieSettingsLink"
import { FeedbackLink } from "@/components/FeedbackLink"
import { AccountMenu as HeaderAccountMenu } from "@/components/user-menus/AccountMenu"
import { accountLinks, catalogAllowed } from "@/components/user-menus/accountLinks"
import type { Account } from "@/components/profile/types"
import { toast } from "@/components/ui/toast"
import { openConsentSettings } from "@/lib/consent"
import { initials } from "@/lib/initials"
import { appPath } from "@/lib/language"
import { adminOrigin, exercisesOrigin } from "@/lib/origins"
import { signOutNow } from "@/lib/signOut"
import { useT } from "@/i18n/useT"

// What this site shows in the shared account menu (components/user-menus).
export function AccountMenu({ account }: { account: Account }) {
  const t = useT()
  const adminTier = Boolean(account.Role) && account.Role !== "user"
  // Event staff open the catalog too (GET /exercises/access, the catalog's own rule).
  const [staff, setStaff] = useState(false)
  useEffect(() => {
    if (adminTier) return
    let cancelled = false
    apiGet<Parameters<typeof catalogAllowed>[0]>("/api/exercises/access", undefined, { required: false })
      .then((access) => { if (!cancelled) setStaff(catalogAllowed(access)) })
      .catch(() => { if (!cancelled) setStaff(false) })
    return () => { cancelled = true }
  }, [adminTier])

  // One POST, no confirmation page; the sign-in page greets with "You have signed out". A failure stays here with a toast.
  const doSignOut = async () => {
    try {
      await signOutNow()
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- A full load discards the authenticated client state.
      window.location.assign(appPath("/sign-in/?signed_out=1"))
    } catch {
      toast.error(() => t("signOut.failed"))
    }
  }

  return <HeaderAccountMenu
    name={`${account.FirstName} ${account.LastName}`.trim() || account.Email}
    detail={account.Email}
    picture={account.Picture ? mediaUrl(account.Picture) : undefined}
    initials={initials(account.FirstName, account.LastName, account.Email)}
    links={accountLinks("id", { adminTier, catalog: adminTier || staff, returnTo: "" }, { id: "", admin: adminOrigin, exercises: exercisesOrigin })}
    feedback={<FeedbackLink />}
    cookiesHref={COOKIE_POLICY_HREF}
    onCookies={openConsentSettings}
    onSignOut={() => void doSignOut()}
  />
}

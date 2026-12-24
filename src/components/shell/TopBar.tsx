"use client"
import { useT } from "@/i18n/useT"
import { usePathname, useSelectedLayoutSegment } from "next/navigation"
import { AccountMenu } from "@/components/user-menus/AccountMenu"
import { accountLinks } from "@/components/user-menus/accountLinks"
import { InboxButton } from "@/components/user-menus/InboxButton"
import { useRole } from "@/lib/useRole"
import { apiPost, mediaUrl } from "@/api/client"
import { RunningTestsMenu } from "./RunningTestsMenu"
import type { Ref } from "react"
import { FeedbackLink } from "@/components/FeedbackLink"
import { openConsentSettings } from "@/lib/consent"
import { COOKIE_POLICY_HREF } from "@/components/consent/cookiePolicyHref"
import { adminOrigin, idOrigin } from "@/lib/origins"
import { initials } from "@/lib/initials"
import { Menu, User as UserIcon } from "lucide-react"
import { Wordmark } from "@/components/brand/Wordmark"

// Sign out from this origin so the API clears the session, then go straight to
// the id sign-in page (same flow as the admin app).
async function signOutAndRedirect(): Promise<void> {
  try {
    await apiPost("/api/auth/sign-out", {}, undefined, { required: false })
  } catch {
    // Even if the call fails, fall through to sign-in.
  }
  if (typeof window !== "undefined") window.location.href = `${idOrigin}/sign-in/`
}

/** `bare`: a bar with no sidebar beside it (no access): the logo stands where the menu button and the section are. */
export function TopBar({ bare, onMenuClick, menuButtonRef }: { bare?: boolean; onMenuClick?: () => void; menuButtonRef?: Ref<HTMLButtonElement> }) {
  const t = useT()
  const pathname = usePathname()
  // the 404 page belongs to no section: the bar carries the name of the site there
  const lost = useSelectedLayoutSegment() === "/_not-found"
  const section = lost ? "app.brand" : pathname.startsWith("/proposals") ? "exercises.nav.proposals" : pathname.startsWith("/guide") ? "exercises.guide.section" : "exercises.nav.catalog"
  const { me, role, can, identity } = useRole()
  const returnTo = typeof window !== "undefined" ? window.location.href : ""
  return (
    <header className="ib-topbar sticky top-0 z-(--ib-z-header) justify-between max-md:px-4!">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {bare ? <Wordmark /> : <>
          <button ref={menuButtonRef} type="button" aria-label={t("exercises.shell.openMenu")} onClick={onMenuClick} className="ib-hit shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-accent md:hidden"><Menu className="h-5 w-5" /></button>
          <span className="truncate text-sm font-semibold text-foreground">{t(section)}</span>
        </>}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {!bare && <RunningTestsMenu />}
        {/* another account starts its bell and menu from nothing */}
        <InboxButton key={`bell:${identity}`} enabled={can("notifications.self")} />
        <AccountMenu
          key={`menu:${identity}`}
          name={me ? `${me.FirstName} ${me.LastName}`.trim() || me.Email : ""}
          detail={me?.Email}
          picture={me?.Picture ? mediaUrl(me.Picture) : undefined}
          /* an account not read shows the neutral person of the loading frame, never a «?» */
          initials={me ? initials(me.FirstName, me.LastName, me.Email) : <UserIcon size={16} aria-hidden="true" />}
          links={accountLinks("exercises", { adminTier: Boolean(role) && role !== "user", catalog: true, returnTo }, { id: idOrigin, admin: adminOrigin, exercises: "" })}
          feedback={<FeedbackLink />}
          cookiesHref={COOKIE_POLICY_HREF}
          onCookies={openConsentSettings}
          onSignOut={() => void signOutAndRedirect()}
        />
      </div>
    </header>
  )
}

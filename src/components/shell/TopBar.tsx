"use client"
import { useT } from "@/i18n/useT"
import Link from "next/link"
import { Wordmark } from "@/components/brand/Wordmark"
import { AccountMenu } from "@/components/user-menus/AccountMenu"
import { accountLinks } from "@/components/user-menus/accountLinks"
import { InboxButton } from "@/components/user-menus/InboxButton"
import { useCatalogAccess } from "./useCatalogAccess"
import { useRole } from "@/lib/useRole"
import { apiPost, mediaUrl } from "@/api/client"
import { Menu, X } from "lucide-react"
import type { Crumb } from "@/components/ui/breadcrumbs"
import { exercisesOrigin, idOrigin } from "@/lib/origins"
import { initials } from "@/lib/initials"
import { openConsentSettings } from "@/lib/consent"
import { COOKIE_POLICY_HREF } from "@/components/consent/cookiePolicyHref"
import { FeedbackLink } from "@/components/FeedbackLink"

// Sign out from the ADMIN origin so DeAuthenticate clears this subdomain's local
// token (httpOnly, out of the id app's reach) and deletes the master session
// server-side, then go straight to the id sign-in page. Signing out via the id
// app instead left the admin local-token intact, so a reload re-entered the
// panel; and bouncing back through admin ran the full silent-SSO before the
// client guard could redirect, stranding the user on a loading screen.
async function signOutAndRedirect(): Promise<void> {
  try {
    await apiPost("/api/auth/sign-out", {}, undefined, { required: false })
  } catch {
    // Even if the call fails, fall through to sign-in — the cookie is httpOnly
    // and short-lived; the worst case is a stale token that expires on its own.
  }
  if (typeof window !== "undefined") window.location.href = `${idOrigin}/sign-in/`
}

// Only the section belongs in the top bar; the object's full title lives in PageHeader.
// On a phone the menu button opens the menu under the bar and, while it is open, shows «×» (the menu closes on any tap
// outside it, this button included).
// brand: a screen without the side menu shows the logo link where the menu button and the section stand.
export function TopBar({ crumbs = [], onMenuClick, menuOpen = false, brand = false, ref }: { crumbs?: readonly Crumb[]; onMenuClick?: () => void; menuOpen?: boolean; brand?: boolean; ref?: React.Ref<HTMLElement> }) {
  const t = useT()
  const section = crumbs[0]
  const { me, role, can, identity } = useRole()
  const returnTo = typeof window !== "undefined" ? window.location.href : ""
  const adminTier = role !== null && role !== "user"
  const catalog = useCatalogAccess(identity)
  return (
    <header ref={ref} className="ib-topbar sticky top-0 z-40 justify-between max-md:px-4!">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {brand ? <Wordmark size="sm" /> : <button type="button" aria-label={t(menuOpen ? "admin.shell.closeMenu" : "admin.shell.openMenu")} aria-expanded={menuOpen} onClick={onMenuClick} className="admin-tap shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-accent md:hidden">{menuOpen ? <X aria-hidden="true" className="h-5 w-5" /> : <Menu aria-hidden="true" className="h-5 w-5" />}</button>}
        {section && <nav aria-label={t("ui.breadcrumbs")} className="min-w-0">
          {section.href && crumbs.length > 1
            ? <Link href={section.href} className="block truncate rounded-sm text-sm text-muted-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ib-action)]">{section.label}</Link>
            : <span aria-current="page" className="block truncate text-sm font-semibold text-foreground">{section.label}</span>}
        </nav>}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {/* another account starts its bell and menu from nothing */}
        <InboxButton key={`bell:${identity}`} enabled={can("notifications.self")} />
        {role === "admin_viewer" && (
          <span className="text-[length:var(--ib-fs-13)] font-medium text-muted-foreground max-md:hidden">
            {t("admin.role.viewOnlyBadge")}
          </span>
        )}
        <AccountMenu
          key={`menu:${identity}`}
          name={me ? `${me.FirstName} ${me.LastName}`.trim() || me.Email : ""}
          detail={me?.Email}
          phoneNote={role === "admin_viewer" ? t("admin.role.viewOnlyBadge") : undefined}
          picture={me?.Picture ? mediaUrl(me.Picture) : undefined}
          initials={initials(me?.FirstName, me?.LastName, me?.Email)}
          links={accountLinks("admin", { adminTier, catalog, returnTo }, { id: idOrigin, admin: "", exercises: exercisesOrigin })}
          feedback={<FeedbackLink />}
          cookiesHref={COOKIE_POLICY_HREF}
          onCookies={openConsentSettings}
          onSignOut={() => void signOutAndRedirect()}
        />
      </div>
    </header>
  )
}

"use client"
import { useT } from "@/i18n/useT"
import { Bell, ChevronsUpDown, User as UserIcon } from "lucide-react"
import { AccountMenu } from "@ui/user-menus/AccountMenu"
import { accountLinks } from "@/components/user-menus/accountLinks"
import { InboxButton } from "@ui/user-menus/InboxButton"
import { useCatalogAccess } from "./useCatalogAccess"
import { useRole } from "@/lib/useRole"
import { apiPost, mediaUrl } from "@/api/client"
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

/** The bell and the account menu: at the bottom of the side menu, or in the bar of a screen without one (a phone). */
export function ShellAccount({ place }: { place: "side" | "bar" }) {
  const t = useT()
  const { me, role, can, identity } = useRole()
  const returnTo = typeof window !== "undefined" ? window.location.href : ""
  const adminTier = role !== null && role !== "user"
  const catalog = useCatalogAccess(identity)
  const side = place === "side"
  const name = me ? `${me.FirstName} ${me.LastName}`.trim() || me.Email : ""
  // An account not read yet shows a neutral person, never a "?".
  const short = me ? initials(me.FirstName, me.LastName, me.Email) : <UserIcon size={16} aria-hidden="true" />
  const note = role === "admin_viewer" ? t("admin.role.viewOnlyBadge") : undefined
  return <>
    {/* another account starts its bell and menu from nothing */}
    <InboxButton key={`bell:${identity}`} enabled={can("notifications.self")} {...(side ? {
      side: "right" as const, align: "end" as const,
      trigger: (label: string, badge: string) => <button type="button" aria-label={label} className="ib-admin-side__item">
        <Bell aria-hidden="true" /><span className="ib-admin-side__label">{t("inbox.title")}</span>{badge && <span aria-hidden="true" className="ib-admin-side__count">{badge}</span>}
      </button>,
    } : {})} />
    <AccountMenu
      key={`menu:${identity}`}
      name={name}
      detail={me?.Email}
      phoneNote={note}
      picture={me?.Picture ? mediaUrl(me.Picture) : undefined}
      initials={short}
      links={accountLinks("admin", { adminTier, catalog, returnTo }, { id: idOrigin, admin: "", exercises: exercisesOrigin }).map((link) => ({ ...link, newTab: link.key === "exercises" }))}
      feedback={<FeedbackLink />}
      cookiesHref={COOKIE_POLICY_HREF}
      onCookies={openConsentSettings}
      onSignOut={() => void signOutAndRedirect()}
      {...(side ? {
        side: "top" as const, align: "start" as const,
        trigger: <button type="button" aria-label={t("accountMenu.label")} className="ib-admin-side__user">
          <span aria-hidden="true" className="ib-admin-side__avatar overflow-hidden">{me?.Picture
            // eslint-disable-next-line @next/next/no-img-element -- static export, unoptimized images
            ? <img src={mediaUrl(me.Picture)} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
            : short}</span>
          <span className="ib-admin-side__person flex-1"><b data-overflow-tip={name}>{name}</b>{note && <small>{note}</small>}</span>
          <ChevronsUpDown aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--ib-on-brand-3)]" />
        </button>,
      } : {})}
    />
  </>
}

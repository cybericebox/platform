"use client"

import "@/styles/account-menu.css"

import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react"
import { ChevronDown, Languages, MessageSquare, type LucideIcon } from "lucide-react"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger, DropdownMenuRadioGroup, DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu"
import { apiGet, mediaUrl } from "@/api/client"

import { appPath, type Lang } from "@/lib/language"
import { switchLanguage } from "@/i18n/switchLanguage"
import { LANGUAGE_OPTIONS, preloadLanguage } from "@/components/LanguageSwitch"
import { signOutNow } from "@/lib/signOut"
import { toast } from "@/components/ui/toast"
import { ACCOUNT_MENU_ICON_PROPS, ACCOUNT_MENU_ICONS, ACCOUNT_MENU_LABELS, accountMenu, catalogAllowed } from "@/lib/accountMenu"
import { adminOrigin, exercisesOrigin } from "@/lib/origins"
import type { Account } from "@/components/profile/types"
import { initials } from "@/lib/initials"
import { openConsentSettings } from "@/lib/consent"
import { FeedbackLink } from "@/components/FeedbackLink"
import { THEME_OPTIONS, useThemeChoice } from "@/components/ThemeToggle"
import { COOKIE_POLICY_HREF } from "@/components/CookieSettingsLink"
import { useLang, useT } from "@/i18n/useT"

const ICON_CLASS = "shrink-0 text-dim group-focus:text-accent-foreground"

// A menu row that shows the current choice and opens the list of choices under itself (one of many: a dot marks it).
function ExpandableChoice({ icon: Icon, label, current, value, options, onValueChange, open, onOpenChange }: {
  icon: LucideIcon
  label: string
  current: ReactNode
  value: string
  options: { value: string; content: ReactNode }[]
  onValueChange: (value: string) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const choicesId = useId()
  const triggerRef = useRef<HTMLDivElement>(null)
  return (
    <>
      <DropdownMenuItem
        ref={triggerRef}
        className="gap-2"
        aria-expanded={open}
        aria-controls={choicesId}
        onSelect={(event) => { event.preventDefault(); onOpenChange(!open) }}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") { event.preventDefault(); onOpenChange(true) }
          if (event.key === "ArrowLeft") { event.preventDefault(); onOpenChange(false) }
        }}
      >
        <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-dim" />
        <span>{label}</span>
        <span className="ml-auto text-xs text-dim">{current}</span>
        <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </DropdownMenuItem>
      {open && (
        <DropdownMenuRadioGroup
          id={choicesId}
          aria-label={label}
          value={value}
          onValueChange={onValueChange}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") {
              event.preventDefault()
              onOpenChange(false)
              triggerRef.current?.focus()
            }
          }}
        >
          {options.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value} className="gap-2">{option.content}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      )}
    </>
  )
}

// Unified account menu (lib/accountMenu): same entries, labels and icons in every app.
export function AccountMenu({ account }: { account: Account }) {
  const t = useT()
  const lang = useLang()
  const [themeChoice, selectTheme] = useThemeChoice()
  // the one open list of choices: theme or language
  const [expanded, setExpanded] = useState<"theme" | "language" | null>(null)
  const currentTheme = THEME_OPTIONS.find((option) => option.value === themeChoice)!
  const currentLanguage = LANGUAGE_OPTIONS.find((option) => option.value === lang)!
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

  const entries = accountMenu(
    "id",
    { adminTier, catalog: adminTier || staff, returnTo: "" },
    { id: "", admin: adminOrigin, exercises: exercisesOrigin },
  )
  const fullName = `${account.FirstName} ${account.LastName}`.trim() || account.Email
  const avatarInitials = initials(account.FirstName, account.LastName, account.Email)

  return (
    <DropdownMenu onOpenChange={(open) => { if (!open) setExpanded(null) }}>
      <DropdownMenuTrigger
        aria-label={t("nav.accountMenu")}
        className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-brand text-sm font-medium text-on-brand focus-visible:outline-2 focus-visible:outline-action"
      >
        {account.Picture ? (
          // eslint-disable-next-line @next/next/no-img-element -- static export, unoptimized images
          <img src={mediaUrl(account.Picture)} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
        ) : (
          avatarInitials
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="account-menu max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto" collisionPadding={16}>
        <DropdownMenuLabel className="account-menu__identity">
          <span className="account-menu__label font-medium" data-overflow-tip={fullName}>{fullName}</span>
          <span className="account-menu__label text-xs font-normal text-dim" data-overflow-tip={account.Email}>{account.Email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {entries.filter((entry) => entry.kind === "link").map((entry) => {
          const Icon = ACCOUNT_MENU_ICONS[entry.key]
          return <DropdownMenuItem key={entry.key} asChild className="group gap-2">
            <a href={entry.href}><Icon {...ACCOUNT_MENU_ICON_PROPS} className={ICON_CLASS} /><span className="account-menu__label">{t(ACCOUNT_MENU_LABELS[entry.key])}</span></a>
          </DropdownMenuItem>
        })}
        {entries.some((entry) => entry.kind === "link") && <DropdownMenuSeparator />}
        <ExpandableChoice
          icon={currentTheme.icon}
          label={t("theme.label")}
          current={t(currentTheme.label)}
          value={themeChoice}
          onValueChange={selectTheme}
          open={expanded === "theme"}
          onOpenChange={(open) => setExpanded(open ? "theme" : null)}
          options={THEME_OPTIONS.map(({ value, icon: Icon, label }) => ({ value, content: <><Icon aria-hidden="true" className="h-4 w-4" />{t(label)}</> }))}
        />
        <ExpandableChoice
          icon={Languages}
          label={t("lang.label")}
          current={<span lang={lang}>{t(currentLanguage.label)}</span>}
          value={lang}
          onValueChange={(value) => { if (value !== lang) void switchLanguage(value as Lang) }}
          open={expanded === "language"}
          onOpenChange={(open) => { if (open) preloadLanguage(lang === "uk" ? "en" : "uk"); setExpanded(open ? "language" : null) }}
          options={LANGUAGE_OPTIONS.map(({ value, label }) => ({ value, content: <span lang={value}>{t(label)}</span> }))}
        />
        {entries.filter((entry) => entry.kind !== "link").map((entry, i) => {
          if (entry.kind === "divider") return <DropdownMenuSeparator key={i} />
          if (entry.kind === "cookies") {
            const Icon = ACCOUNT_MENU_ICONS.cookies
            // A link to the cookie policy. With JS only the navigation is cancelled (on the native event,
            // so the menu still sees the select and closes); the panel opens once focus is back on the trigger.
            return (
              <Fragment key={i}>
                {/* "Send feedback" is a normal menu item here, as in the other apps */}
                <DropdownMenuItem asChild className="group gap-2">
                  <FeedbackLink><MessageSquare {...ACCOUNT_MENU_ICON_PROPS} className={ICON_CLASS} /><span className="account-menu__label">{t("feedback.link")}</span></FeedbackLink>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="group gap-2" onSelect={() => { window.setTimeout(openConsentSettings, 0) }}>
                  <a href={COOKIE_POLICY_HREF} aria-label={t(ACCOUNT_MENU_LABELS.cookiesAria)} onClick={(e) => e.nativeEvent.preventDefault()}>
                    <Icon {...ACCOUNT_MENU_ICON_PROPS} className={ICON_CLASS} /><span className="account-menu__label">{t(ACCOUNT_MENU_LABELS.cookies)}</span>
                  </a>
                </DropdownMenuItem>

              </Fragment>
            )
          }
          const key = "signOut"
          const Icon = ACCOUNT_MENU_ICONS[key]
          return (
            <DropdownMenuItem key={key} className="group gap-2" onSelect={() => void doSignOut()}>
              <Icon {...ACCOUNT_MENU_ICON_PROPS} className={ICON_CLASS} /><span className="account-menu__label">{t(ACCOUNT_MENU_LABELS[key])}</span>
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

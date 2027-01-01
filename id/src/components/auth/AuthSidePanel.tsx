"use client"

import * as React from "react"
import {
  Activity,
  BookOpen,
  Boxes,
  Code,
  Flag,
  Gauge,
  GraduationCap,
  Lock,
  Monitor,
  Network,
  Puzzle,
  Server,
  ShieldCheck,
  TrendingUp,
  Users,
} from "lucide-react"
import { Logo } from "@/components/brand/Logo"
import { ThemeSwitch } from "@/components/ThemeToggle"
import { LanguageSwitch } from "@/components/LanguageSwitch"
import { FooterLinks } from "@/components/PageFooter"
import { Tooltip } from "@/components/ui/tooltip"
import { cn } from "@/utils/cn"
import { BRAND_HEAD, BRAND_TAIL } from "@/i18n/brand"
import { tSegments } from "@/i18n/t"
import "./auth-panel.css"
import { useT } from "@/i18n/useT"

export type AuthVariant =
  | "signin"
  | "signup"
  | "recover"
  | "reset"
  | "setup"

// The department line ("With the support of the department…") is shown only when NEXT_PUBLIC_SHOW_ICE_DEPARTMENT_SUPPORT is `true` (default off): the full line and the
// plain copyright are both in the markup and src/styles/cfg.css shows one of them. The links are fixed.
const PARTNER_ICE_NURE_URL = "https://ice.nure.ua/ua/"
const PARTNER_NURE_URL = "https://nure.ua"

type Item = { icon: React.ComponentType<{ size?: number; className?: string }>; key: string }

// A page that says its link no longer works takes the general copy: the panel never invites to what cannot be done there.
export const DEAD_LINK_PANEL: AuthVariant = "signup"

// Three strengths of the platform on every page, different on each. Titles are two lines: authPanel.<variant>.title1 / title2.
const PANELS: Record<AuthVariant, Item[]> = {
  signin: [
    { icon: Network, key: "authPanel.item.realNetworks" },
    { icon: Server, key: "authPanel.item.machines" },
    { icon: TrendingUp, key: "authPanel.item.liveRating" },
  ],
  signup: [
    { icon: Boxes, key: "authPanel.item.teamLab" },
    { icon: Users, key: "authPanel.item.soloTeam" },
    { icon: Gauge, key: "authPanel.item.levels" },
  ],
  recover: [
    { icon: Puzzle, key: "authPanel.item.fields" },
    { icon: Activity, key: "authPanel.item.autoCheck" },
    { icon: ShieldCheck, key: "authPanel.item.safePlace" },
  ],
  reset: [
    { icon: Monitor, key: "authPanel.item.inBrowser" },
    { icon: Lock, key: "authPanel.item.fullNetwork" },
    { icon: BookOpen, key: "authPanel.item.theoryPractice" },
  ],
  setup: [
    { icon: Flag, key: "authPanel.item.stories" },
    { icon: GraduationCap, key: "authPanel.item.bothFormats" },
    { icon: Code, key: "authPanel.item.openSource" },
  ],
}

// Static export: the year is fixed at build time.
const YEAR = new Date().getFullYear()

// Faint isometric ice-cube lattice behind the panel copy, fading towards the text side.
function PanelArt() {
  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute inset-0 -z-10 h-full w-full text-on-brand opacity-[0.10]"
      style={{ maskImage: "linear-gradient(100deg, transparent 15%, #000 75%)" }}
    >
      <defs>
        <pattern id="ib-cubes" width="56" height="97" patternUnits="userSpaceOnUse">
          <path
            d="M28 0 L56 16 L28 32 L0 16 Z M0 16 V48 L28 64 V32 M56 16 V48 L28 64 M28 64 V97 M0 48 L0 81 L28 97 M56 48 V81 L28 97"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#ib-cubes)" />
    </svg>
  )
}

// The decorative half of the auth split layout — per-page copy on the brand
// mass (ds-v2 .ib-mass): crest, page copy, links, legal line. Hidden below lg.
export function AuthSidePanel({
  className,
  variant = "signin",
}: {
  className?: string
  variant?: AuthVariant
}) {
  const t = useT()
  const items = PANELS[variant]
  return (
    <aside className={cn("ib-mass relative hidden overflow-hidden lg:block", className)}>
      <PanelArt />
      {/* wide screens only: crest, per-page copy, legal line */}
      {/* A short window: the panel closes its gaps so that the page does not scroll for its decoration. */}
      <div className="mx-auto flex h-full max-w-xl flex-col px-10 py-14 xl:px-12 [@media(max-height:850px)]:py-6">
        <div className="flex flex-col items-start gap-4 [@media(max-height:850px)]:gap-2 [@media(max-height:850px)]:[&>:first-child]:!h-16 [@media(max-height:850px)]:[&>:first-child]:!w-16">
          <Logo size={104} />
          <span className="whitespace-nowrap text-lg font-semibold tracking-tight text-on-brand">
            {BRAND_HEAD}<span className="text-ice-on-brand">ICE</span>{BRAND_TAIL}
          </span>
        </div>

        <div className="my-auto flex flex-col gap-8 py-12 [@media(max-height:850px)]:gap-5 [@media(max-height:850px)]:py-5">
          <h2 className="text-balance text-[clamp(28px,3vw,40px)] font-semibold leading-[1.1] text-on-brand">
            {t(`authPanel.${variant}.title1`)}{" "}
            {t(`authPanel.${variant}.title2`)}
          </h2>
          <ul className="flex flex-col gap-4 [@media(max-height:850px)]:gap-2">
            {items.map(({ icon: Icon, key }) => (
              <li key={key} className="flex items-start gap-3">
                <Icon size={20} className="mt-px shrink-0 text-on-brand-3" />
                <span className="text-sm font-medium leading-snug text-on-brand-2">{t(key)}</span>
              </li>
            ))}
          </ul>
        </div>

        <footer className="flex flex-col items-start gap-4 border-t border-brand-line pt-5 text-xs leading-relaxed text-on-brand-3 [@media(max-height:850px)]:gap-2.5 [@media(max-height:850px)]:pt-3">
          <FooterLinks
            className="w-full auto-cols-[minmax(max-content,1fr)] grid-flow-col grid-rows-2 justify-items-start gap-x-6 gap-y-3 text-2xs xl:text-xs [@media(max-height:850px)]:gap-y-1.5"
            linkClassName="ib-tap text-on-brand-2 hover:text-on-brand"
          />
          {/* bottom-left: the reCAPTCHA badge occupies the bottom-right corner */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <ThemeSwitch onMass />
            <LanguageSwitch onMass />
          </div>
          <p className="auth-legal text-2xs xl:text-xs">
            <span className="cfg-ice-support-off">{t("authPanel.legalPlain", { year: YEAR })}</span>
            <span className="cfg-ice-support">{tSegments("authPanel.legal", {
              year: YEAR,
              department: (
                <Tooltip content={t("authPanel.departmentFull")}>
                  <a href={PARTNER_ICE_NURE_URL} target="_blank" rel="noopener noreferrer" className="rounded-xs font-medium whitespace-nowrap text-on-brand underline decoration-current/45 decoration-1 underline-offset-3 hover:text-ice-on-brand hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-brand">
                    {t("authPanel.legalLink")}
                  </a>
                </Tooltip>
              ),
              nure: (
                <Tooltip content={t("authPanel.nureFull")}>
                  <a href={PARTNER_NURE_URL} target="_blank" rel="noopener noreferrer" className="rounded-xs font-medium whitespace-nowrap text-on-brand underline decoration-current/45 decoration-1 underline-offset-3 hover:text-ice-on-brand hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-brand">
                    {t("authPanel.nure")}
                  </a>
                </Tooltip>
              ),
            }, { groupFrom: 1 })}</span>
          </p>
        </footer>
      </div>
    </aside>
  )
}

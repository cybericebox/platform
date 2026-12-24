"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname, useSelectedLayoutSegment } from "next/navigation"
import { ArrowLeft, BookOpen, BrainCircuit, ClipboardList, PanelLeftClose, PanelLeftOpen, Puzzle, X } from "lucide-react"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { functionalAllowed } from "@/lib/consent"
import { STORAGE_SIDE_COLLAPSED } from "@/lib/storageKeys"
import { useBrainUse } from "@/lib/useBrainUse"
import { RunningTestsMenu } from "./RunningTestsMenu"
import { ShellAccount } from "./ShellAccount"
import { Logo } from "@/components/brand/Logo"
import { BRAND_HEAD, BRAND_ICE, BRAND_TAIL } from "@/i18n/brand"
import { BACK_LABELS } from "@/lib/backLink"
import { useBackLink } from "@/lib/useBackLink"
import { useExerciseAccess } from "./AccessContext"

function readFolded(): boolean {
  try { return window.localStorage.getItem(STORAGE_SIDE_COLLAPSED) === "1" } catch { return false }
}
function keepFolded(folded: boolean) {
  if (!functionalAllowed()) return
  try { if (folded) window.localStorage.setItem(STORAGE_SIDE_COLLAPSED, "1"); else window.localStorage.removeItem(STORAGE_SIDE_COLLAPSED) } catch { /* Blocked storage: the choice lives until a reload. */ }
}

/** The name of an item beside its icon while the menu is folded. */
function FoldedTip({ text, children }: { text: string; children: React.ReactElement }) {
  return text ? <HoverTooltip text={text} side="right">{children}</HoverTooltip> : children
}

// account: the bell and the account menu stand at the bottom (a wide screen; on a phone they are in the top bar).
export function Sidebar({ onNavigate, onClose, account = false }: { onNavigate?: () => void; onClose?: () => void; account?: boolean }) {
  const t = useT()
  // Folded to a strip of icons by hand (a wide screen only); kept in this browser.
  const [folded, setFolded] = useState(() => account && readFolded())
  const fold = (next: boolean) => { setFolded(next); keepFolded(next) }
  const pathname = usePathname()
  // The 404 page stands in the same shell: it belongs to no section, whatever the address says.
  const lost = useSelectedLayoutSegment() === "/_not-found"
  const { access } = useExerciseAccess()
  const brain = useBrainUse()
  const [returnTo, setReturnTo] = useState<string | null>(null)
  useEffect(() => {
    const search = new URLSearchParams(window.location.search)
    const next = search.get("return_to") ?? search.get("return")
    queueMicrotask(() => setReturnTo(next))
  }, [pathname])
  const back = useBackLink(returnTo)
  const leads = back && (back.kind === "admin" || back.kind === "event") ? { href: back.href, kind: back.kind } : null
  const items = [
    { href: "/", label: "exercises.nav.catalog", icon: Puzzle, active: !lost && !pathname.startsWith("/proposals") && !pathname.startsWith("/guide") && !pathname.startsWith("/assistant") },
    ...(brain ? [{ href: "/assistant/", label: "exercises.nav.assistant", icon: BrainCircuit, active: !lost && pathname.startsWith("/assistant") }] : []),
    { href: "/guide/", label: "exercises.nav.guide", icon: BookOpen, active: !lost && pathname.startsWith("/guide") },
    ...(access?.IsAdmin ? [{ href: "/proposals", label: "exercises.nav.proposals", icon: ClipboardList, active: !lost && pathname.startsWith("/proposals") }] : []),
  ]
  return (
    <aside data-folded={folded || undefined} className="ib-admin-side h-full w-[var(--ib-admin-side-w)] shrink-0 bg-[var(--ib-brand)] text-[var(--ib-on-brand)]" aria-label={t("exercises.app.title")}>
      <div className="ib-admin-side__head">
        <Logo size={32} className="shrink-0" />
        <div className="ib-admin-side__title">
          <b className="truncate">{BRAND_HEAD}<span className="text-[var(--ib-ice-on-brand)]">{BRAND_ICE}</span>{BRAND_TAIL}</b>
          <small>{t("exercises.app.title")}</small>
        </div>
        {account && <HoverTooltip text={t(folded ? "exercises.shell.unfold" : "exercises.shell.fold")} side="right"><button type="button" onClick={() => fold(!folded)} aria-expanded={!folded} aria-label={t(folded ? "exercises.shell.unfold" : "exercises.shell.fold")} className="ib-admin-side__fold">{folded ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}</button></HoverTooltip>}
        {onClose && <button type="button" onClick={onClose} aria-label={t("exercises.shell.closeMenu")} className="ib-hit shrink-0 rounded p-1.5 hover:bg-[var(--ib-brand-hover)] md:hidden"><X className="h-5 w-5" /></button>}
      </div>
      <nav className="ib-admin-side__nav" aria-label={t("exercises.nav.label")}>
        {items.map((item) => <FoldedTip key={item.href} text={folded ? t(item.label) : ""}><Link href={item.href} className="ib-admin-side__item" aria-current={item.active ? "page" : undefined} onClick={onNavigate}>
          <item.icon aria-hidden="true" /><span className="ib-admin-side__label">{t(item.label)}</span>
        </Link></FoldedTip>)}
      </nav>
      {/* the way back to the site the person came from: a block of its own */}
      {leads && <div className="ib-admin-side__foot">
        <FoldedTip text={folded ? t(BACK_LABELS[leads.kind]) : ""}><a href={leads.href} className="ib-admin-side__item min-w-0"><ArrowLeft aria-hidden="true" /><span className="ib-admin-side__label" data-overflow-tip={t(BACK_LABELS[leads.kind])}>{t(BACK_LABELS[leads.kind])}</span></a></FoldedTip>
      </div>}
      {account && <div className="ib-admin-side__foot">
        <RunningTestsMenu side />
        <ShellAccount place="side" />
      </div>}
    </aside>
  )
}

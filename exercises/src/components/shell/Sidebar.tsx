"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useState } from "react"
import { usePathname, useSelectedLayoutSegment } from "next/navigation"
import { BookOpen, BrainCircuit, ClipboardList, Puzzle, Server } from "lucide-react"
import { SideMenu } from "@ui/side-menu/SideMenu"
import { STORAGE_SIDE_COLLAPSED } from "@/lib/storageKeys"
import { useBrainUse } from "@/lib/useBrainUse"
import { useMyLabs } from "./MyLabs"
import { ShellAccount } from "./ShellAccount"
import { Logo } from "@/components/brand/Logo"
import { BRAND_HEAD, BRAND_ICE, BRAND_TAIL } from "@/i18n/brand"
import { useBackLink } from "@/lib/useBackLink"
import { useExerciseAccess } from "./AccessContext"

// account: the bell and the account menu stand at the bottom (a wide screen; on a phone they are in the top bar).
export function Sidebar({ onNavigate, onClose, account = false }: { onNavigate?: () => void; onClose?: () => void; account?: boolean }) {
  const t = useT()
  const pathname = usePathname()
  // The 404 page stands in the same shell: it belongs to no section, whatever the address says.
  const lost = useSelectedLayoutSegment() === "/_not-found"
  const { access } = useExerciseAccess()
  const brain = useBrainUse()
  const labs = useMyLabs()
  const [returnTo, setReturnTo] = useState<string | null>(null)
  useEffect(() => {
    const search = new URLSearchParams(window.location.search)
    const next = search.get("return_to") ?? search.get("return")
    queueMicrotask(() => setReturnTo(next))
  }, [pathname])
  const back = useBackLink(returnTo)
  const leads = back && (back.kind === "admin" || back.kind === "event") ? { href: back.href, kind: back.kind } : null
  const items = [
    { href: "/", label: "exercises.nav.catalog", icon: Puzzle, active: !lost && !pathname.startsWith("/proposals") && !pathname.startsWith("/guide") && !pathname.startsWith("/cyber-brain") },
    // Not a page: it opens the list of the person's labs over the page.
    ...(labs.may ? [{ href: "#my-labs", label: "exercises.nav.stands", icon: Server, active: false, onSelect: labs.open,
      trail: labs.count > 0 ? <span className="ib-admin-side__count">{labs.count}</span> : undefined }] : []),
    ...(brain ? [{ href: "/cyber-brain/", label: "exercises.nav.assistant", icon: BrainCircuit, active: !lost && pathname.startsWith("/cyber-brain") }] : []),
    { href: "/guide/", label: "exercises.nav.guide", icon: BookOpen, active: !lost && pathname.startsWith("/guide") },
    ...(access?.IsAdmin ? [{ href: "/proposals", label: "exercises.nav.proposals", icon: ClipboardList, active: !lost && pathname.startsWith("/proposals") }] : []),
  ]
  return (
    <SideMenu
      className="h-full w-[var(--ib-admin-side-w)] shrink-0 bg-[var(--ib-brand)] text-[var(--ib-on-brand)]"
      ariaLabel={t("exercises.app.title")}
      navLabel={t("exercises.nav.label")}
      head={<>
        <Logo size={32} className="shrink-0" />
        <div className="ib-admin-side__title">
          <b className="truncate">{BRAND_HEAD}<span className="text-[var(--ib-ice-on-brand)]">{BRAND_ICE}</span>{BRAND_TAIL}</b>
          <small>{t("exercises.app.title")}</small>
        </div>
      </>}
      items={items.map((item) => ({ href: item.href, label: t(item.label), icon: item.icon, current: item.active,
        onSelect: "onSelect" in item ? item.onSelect : undefined, trail: "trail" in item ? item.trail : undefined }))}
      pathname={pathname}
      back={leads ? { href: leads.href, label: t(leads.kind === "admin" ? "ui.sideMenu.back.admin" : "ui.sideMenu.back.event") } : null}
      account={account && <ShellAccount place="side" />}
      foldable={account}
      storageKey={STORAGE_SIDE_COLLAPSED}
      labels={{ fold: t("exercises.shell.fold"), unfold: t("exercises.shell.unfold"), close: t("exercises.shell.closeMenu"), pin: t("ui.sideMenu.pin"), unpin: t("ui.sideMenu.unpin") }}
      onNavigate={onNavigate}
      onClose={onClose}
      closeClassName="ib-hit shrink-0 rounded p-1.5 hover:bg-[var(--ib-brand-hover)] md:hidden"
    />
  )
}

"use client"
// The shell before the session and the rights are known: the column of the menu and the top bar stand where they will
// be, in the static HTML too, and only the content area waits. No item, section name or account is drawn here. Its
// boxes repeat Sidebar and TopBar; the columns switch in CSS, since the server cannot know the width.
import { useT } from "@/i18n/useT"
import { Bell, Menu, User as UserIcon } from "lucide-react"
import { Logo } from "@/components/brand/Logo"
import { LoadingArea } from "@/components/ui/spinner"
import { BRAND_HEAD, BRAND_ICE, BRAND_TAIL } from "@/i18n/brand"

export function ShellFrame() {
  const t = useT()
  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      <div aria-hidden="true" data-frame-side className="ib-admin-side h-full w-[var(--ib-admin-side-w)] shrink-0 bg-[var(--ib-brand)] text-[var(--ib-on-brand)] max-md:hidden!">
        <div className="ib-admin-side__head">
          <Logo size={32} className="shrink-0" />
          <div className="ib-admin-side__title">
            <b className="truncate">{BRAND_HEAD}<span className="text-[var(--ib-ice-on-brand)]">{BRAND_ICE}</span>{BRAND_TAIL}</b>
            {/* the line of the area's name is kept empty */}
            <small>{"\u00a0"}</small>
          </div>
        </div>
        <div className="flex-1" />
        <div data-placeholder className="ib-admin-side__foot">
          <span className="ib-admin-side__item"><Bell /></span>
          <span className="ib-admin-side__user"><span className="ib-admin-side__avatar"><UserIcon size={16} /></span></span>
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col bg-[var(--ib-surface)]">
        <header data-frame-bar className="ib-topbar sticky top-0 z-40 justify-between md:hidden! max-md:px-4!">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span aria-hidden="true" className="shrink-0 rounded-md p-1.5 text-muted-foreground md:hidden"><Menu className="h-5 w-5" /></span>
          </div>
          {/* the bell and the avatar keep their places and icons; they do nothing yet */}
          <div aria-hidden="true" className="flex shrink-0 items-center gap-3 text-muted-foreground">
            <span data-placeholder className="inline-flex h-9 w-9 items-center justify-center"><Bell size={18} strokeWidth={2} /></span>
            <span data-placeholder className="inline-flex h-9 w-9 items-center justify-center"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--ib-brand)] text-[var(--ib-on-brand)]"><UserIcon size={16} /></span></span>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="relative flex min-h-0 flex-1 flex-col overflow-auto bg-background p-4 md:px-6 md:py-4"><LoadingArea className="h-full flex-1" label={t("admin.loading")} /></main>
      </div>
    </div>
  )
}

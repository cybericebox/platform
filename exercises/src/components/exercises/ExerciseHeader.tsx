"use client"

import { PageMenu } from "@/components/ui/page-menu"
import { useT } from "@/i18n/useT"
import { getLocale } from "@/lib/language"
import Link from "next/link"
import {
  BrainCircuit,
  Archive, ArchiveRestore, ArrowLeft, BookOpen, Camera, Copy, Check, CircleAlert, Download, Ellipsis, Eye, FileCode, History, Pencil, Play,
  RotateCcw, Trash2, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@ui/controls/dropdown-menu"
import { formatBookingRange } from "@/lib/bookingFormat"
import { Spinner } from "@/components/ui/spinner"
import type { AutosaveStatus } from "@/lib/autosaveQueue"
import type { ReactNode } from "react"
import type { ExerciseBadgeKind } from "@/lib/exerciseStatus"
import { cn } from "@/utils/cn"
import { guideHref } from "@/content/guide/registry"
import { HoverTooltip } from "@/components/ui/hover-tooltip"

export type HeaderMode = "new" | "view" | "edit" | "version" | "readonly"
export type HeaderPermissions = { write: boolean; publish: boolean; delete: boolean; export: boolean; archive: boolean }
export type HeaderBadge = { kind: ExerciseBadgeKind; label?: string } | { kind: "version"; label: string }
export type TestVariantOption = { index: number; label: string; disabled: boolean; reason?: string }

export type ExerciseHeaderProps = {
  mode: HeaderMode
  title: string
  badge: HeaderBadge | null
  /** Shown on the title line after the status (infrastructure, access, fork/proposal). */
  meta?: ReactNode
  saveStatus: AutosaveStatus
  permissions: HeaderPermissions
  archived: boolean
  publishable: boolean
  /** Publishing is shown but disabled; the reason (resources without an approval) appears in a tooltip. */
  publishBlockedReason?: string
  revertable: boolean
  busy: boolean
  /** The action that keeps the header busy: its button names it (“Publishing”). */
  running?: string | null
  testAvailable: boolean
  /** The test action is shown but disabled; the reason (when known) appears in a tooltip. */
  testBlocked?: boolean
  testBlockedReason?: string
  /** The author's next booked window, and the way to give it up. */
  booking?: { From: string; To: string }
  onCancelBooking?: () => void
  usageEvents: string[]
  /** Events that use the module and that the reader does not see: it is in use all the same. */
  otherEvents?: number
  onRetrySave: () => void
  onCancelNew: (event: React.MouseEvent) => void
  /** Opens the start of a test lab (the page asks which variant). */
  onTest: () => void
  /** Has Cyber Brain solve the tasks as a participant; absent when it cannot or a check goes on. */
  onSolve?: () => void
  /** The check is shown but cannot be started: why. */
  solveBlockedReason?: string
  /** A test is being started without the dialog: the button says so. */
  testing?: boolean
  /** The caller already has a test lab running for this exercise: its lease end (ISO). */
  activeTestUntil?: string | null
  onOpenTest?: () => void
  onHistory: () => void
  onEdit: () => void
  onDone: () => void
  /** A new module that cannot be saved yet: why. */
  saveBlockedReason?: string
  onPublish: () => void
  onSnapshot: () => void
  onRevert: () => void
  onExport: () => void
  onArchive: () => void
  onUnarchive: () => void
  onDelete: () => void
  /** “Document”: the document the editor builds from the current state. */
  onDocument?: () => void
  /** Managers, published event exercises: propose to the catalog. */
  /** Goes on with the module in a conversation with Cyber Brain. */
  onAssistant?: () => void
  /** Whoever may create modules and reads this one in full: copy it. */
  onDuplicate?: () => void
  /** Whoever may test: walk through the module as a participant reads it, without its laboratory. */
  onPreview?: () => void
  /** Render only when a working, separately approved reimport destination exists. */
  onImportUpdate?: () => void
}

const BADGE_CLASS: Record<HeaderBadge["kind"], string> = {
  none: "text-muted-foreground",
  published: "text-[var(--ib-ok)]",
  changes: "text-[var(--ib-warn)]",
  archived: "text-muted-foreground",
  version: "text-primary",
}

const ICON = "h-4 w-4"

function StatusBadge({ badge }: { badge: HeaderBadge }) {
  const t = useT()
  const label = badge.label ?? t(`admin.exPage.badge.${badge.kind}`)
  return (
    <span
      data-badge={badge.kind}
      className={cn(
        "general-status inline-flex items-baseline gap-1.5 text-[13px] leading-[18px]",
        BADGE_CLASS[badge.kind]
      )}
    >
      {label}
    </span>
  )
}

function SaveIndicator({ status, onRetry, stored }: { status: AutosaveStatus; onRetry: () => void; stored: boolean }) {
  const t = useT()
  if (status === "error") {
    return (
      <span role="status" className="inline-flex items-baseline gap-1.5 text-[13px] leading-[18px] text-destructive">
        <CircleAlert aria-hidden="true" className="h-3.5 w-3.5 self-center" />
        {t("admin.exPage.save.error")}
        <span aria-hidden="true">·</span>
        <button type="button" className="underline underline-offset-2" onClick={onRetry}>
          {t("admin.exPage.save.retry")}
        </button>
      </span>
    )
  }
  // Nothing waiting counts as saved: the indicator is always there beside the status. A module that was never saved says nothing.
  // A module never saved has nothing to say while a change only waits (the page settling its own values included).
  if ((status === "idle" || status === "pending") && !stored) return null
  const saved = status === "saved" || status === "idle"
  return (
    <span role="status" className="inline-flex items-baseline gap-1.5 text-[13px] leading-[18px] text-muted-foreground">
      {saved ? (
        <Check aria-hidden="true" className="h-3.5 w-3.5 self-center" />
      ) : (
        <span aria-hidden="true" className="inline-flex self-center"><Spinner size="sm" /></span>
      )}
      {t(saved ? "admin.exPage.save.saved" : "admin.exPage.save.saving")}
    </span>
  )
}

function MoreMenu(props: ExerciseHeaderProps) {
  const t = useT()
  const { permissions, archived, usageEvents, otherEvents = 0, busy } = props
  const snapshot = permissions.write && !archived
  const transfer = Boolean(props.onDuplicate || props.onAssistant) || permissions.export || (permissions.write && !archived && props.onImportUpdate)
  const lifecycle = permissions.archive || permissions.write || permissions.delete
  const inUse = usageEvents.length + otherEvents > 0
  const usedBy = [...usageEvents.map((name) => t("admin.exPage.action.eventName", { name })), ...(otherEvents > 0 ? [t("admin.exPage.action.otherEvents", { count: otherEvents })] : [])].join(", ")
  return <DropdownMenu>
    <HoverTooltip text={t("admin.exPage.action.more")}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="icon" aria-label={t("admin.exPage.action.more")} disabled={busy} className="general-utility">
          <Ellipsis aria-hidden="true" className={ICON} />
        </Button>
      </DropdownMenuTrigger>
    </HoverTooltip>
    <DropdownMenuContent align="end" className="w-72">
      {props.onDocument && <>
        <DropdownMenuGroup aria-label={t("ed.shell.menu.documentTitle")}>
          <DropdownMenuItem className="gap-2" onSelect={props.onDocument}><FileCode aria-hidden="true" className={ICON} />{t("ed.shell.menu.document")}</DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
      </>}
      <DropdownMenuGroup aria-label={t("admin.exGeneral.versions")}>
        <DropdownMenuItem className="gap-2" onSelect={props.onHistory}><History aria-hidden="true" className={ICON} />{t("admin.exPage.action.history")}</DropdownMenuItem>
        {props.onPreview && <DropdownMenuItem className="gap-2" disabled={busy} onSelect={props.onPreview}><Eye aria-hidden="true" className={ICON} />{t("exercises.preview.action")}</DropdownMenuItem>}
        {snapshot && <DropdownMenuItem className="gap-2" onSelect={props.onSnapshot}><Camera aria-hidden="true" className={ICON} />{t("admin.exPage.action.snapshot")}</DropdownMenuItem>}
      </DropdownMenuGroup>
      {transfer && <>
        <DropdownMenuSeparator />
        <DropdownMenuGroup aria-label={t("admin.exGeneral.transfer")}>
          {props.onAssistant && <DropdownMenuItem className="gap-2" onSelect={props.onAssistant}><BrainCircuit aria-hidden="true" className={ICON} />{t("exercises.assistant.improve")}</DropdownMenuItem>}
          {permissions.write && !archived && props.onImportUpdate && <DropdownMenuItem className="gap-2" onSelect={props.onImportUpdate}><Upload aria-hidden="true" className={ICON} />{t("admin.exGeneral.importUpdate")}</DropdownMenuItem>}
          {props.onDuplicate && <DropdownMenuItem className="gap-2" onSelect={props.onDuplicate}><Copy aria-hidden="true" className={ICON} />{t("exercises.duplicate.action")}</DropdownMenuItem>}
          {permissions.export && <DropdownMenuItem className="gap-2" onSelect={props.onExport}><Download aria-hidden="true" className={ICON} />{t("admin.exPage.action.export")}</DropdownMenuItem>}
        </DropdownMenuGroup>
      </>}
      {lifecycle && <>
        <DropdownMenuSeparator />
        <DropdownMenuGroup aria-label={t("admin.exGeneral.lifecycle")}>
          {permissions.archive && (archived
            ? <DropdownMenuItem className="gap-2" onSelect={props.onUnarchive}><ArchiveRestore aria-hidden="true" className={ICON} />{t("admin.exPage.action.unarchive")}</DropdownMenuItem>
            : <DropdownMenuItem className="gap-2" onSelect={props.onArchive}><Archive aria-hidden="true" className={ICON} />{t("admin.exPage.action.archive")}</DropdownMenuItem>)}
          {permissions.delete && <>
            <DropdownMenuItem className="gap-2 text-destructive focus:text-destructive" disabled={inUse} onSelect={props.onDelete}><Trash2 aria-hidden="true" className={ICON} />{t("admin.exPage.action.delete")}</DropdownMenuItem>
            {inUse && <p className="px-2 pb-1.5 pl-8 text-xs text-muted-foreground">{t("admin.exPage.action.deleteInUse", { events: usedBy })}</p>}
          </>}
        </DropdownMenuGroup>
      </>}
    </DropdownMenuContent>
  </DropdownMenu>
}

export function ExerciseHeader(props: ExerciseHeaderProps) {
  const t = useT()
  const { mode, title, badge, saveStatus, permissions, archived, publishable, busy, testAvailable } = props
  const created = mode !== "new"
  return <header className="general-shared-header">
    <HoverTooltip text={t("admin.exDetail.back")} describe><Link href="/" aria-label={t("admin.exDetail.back")} className="general-back"><ArrowLeft aria-hidden="true" className="h-4 w-4" /></Link></HoverTooltip>
    <div className="general-identity">
      <h1 className="break-words text-xl font-semibold leading-[1.3] tracking-tight text-foreground md:text-2xl">{title}</h1>
      <div className="general-context">
        {badge && <StatusBadge badge={badge} />}
        {props.meta}
        {(mode === "edit" || mode === "new") && <SaveIndicator stored={props.mode !== "new"} status={saveStatus} onRetry={props.onRetrySave} />}
      </div>
    </div>
    <div className="general-utilities">
      {!(created && mode !== "readonly" && mode !== "version") && <HoverTooltip text={t("admin.exGuide.module")} describe><Button asChild variant="outline" size="icon" className="general-utility"><Link href={guideHref("module")} aria-label={t("admin.exGuide.module")}><BookOpen aria-hidden="true" className={ICON} /></Link></Button></HoverTooltip>}
      {mode === "version" && <HoverTooltip text={t("admin.exPage.action.history")} describe>
        <Button type="button" variant="outline" size="icon" className="general-utility" aria-label={t("admin.exPage.action.history")} onClick={props.onHistory}><History aria-hidden="true" className={ICON} /></Button>
      </HoverTooltip>}
      {created && mode !== "readonly" && mode !== "version" && <MoreMenu {...props} />}
      {/* A module that is only read may still be exported by whoever holds that on it. */}
      {mode === "readonly" && permissions.export && <PageMenu items={[{ label: t("admin.exPage.action.export"), icon: Download, onSelect: props.onExport }]} />}
    </div>
    {mode !== "readonly" && mode !== "version" && <div className="general-primary-actions">
      {created && testAvailable && <span className="general-direct-test">{(() => {
        const button = <Button type="button" variant="outline" busy={props.testing} busyLabel={t("ed.d.start.busy")} disabled={busy || Boolean(props.testBlocked)} onClick={props.onTest}>
          <Play aria-hidden="true" className={cn(ICON, "mr-1.5 general-test-icon")} /><span className="general-test-label">{t("admin.exPage.action.test")}</span>
        </Button>
        return props.testBlockedReason ? <HoverTooltip text={props.testBlockedReason} describe>{button}</HoverTooltip> : button
      })()}</span>}
      {created && props.onSolve && <span className="general-direct-test general-direct-solve">{(() => {
        const button = <Button type="button" variant="outline" disabled={busy || Boolean(props.solveBlockedReason)} onClick={props.onSolve}>
          <BrainCircuit aria-hidden="true" className={cn(ICON, "mr-1.5 general-test-icon")} /><span className="general-test-label">{t("exercises.solve.action")}</span>
        </Button>
        return <HoverTooltip text={props.solveBlockedReason ?? t("exercises.solve.hint")} describe>{button}</HoverTooltip>
      })()}</span>}
      {mode === "new" && <Button asChild variant="outline"><Link href="/" data-allow-leave onClick={props.onCancelNew}>{t("admin.ex.create.cancel")}</Link></Button>}
      {mode === "view" && permissions.write && !archived && <Button type="button" disabled={busy} onClick={props.onEdit}><Pencil aria-hidden="true" className={cn(ICON, "mr-1.5")} />{t("admin.exPage.action.edit")}</Button>}
      {/* Only while editing and only when the working copy differs from the published one. */}
      {mode === "edit" && permissions.write && props.revertable && !archived && <span className="general-direct-test">
        <HoverTooltip text={t("admin.exPage.action.revertHint")} describe>
          <Button type="button" variant="outline" disabled={busy} onClick={props.onRevert}><RotateCcw aria-hidden="true" className={cn(ICON, "mr-1.5 general-test-icon")} /><span className="general-test-label">{t("admin.exPage.action.revert")}</span></Button>
        </HoverTooltip>
      </span>}
      {/* A draft saves itself: «Done» only leaves editing. A new module is made by «Save». */}
      {mode === "edit" && <Button type="button" variant="outline" disabled={busy} onClick={props.onDone}><Check aria-hidden="true" className={cn(ICON, "mr-1.5")} />{t("admin.exPage.action.done")}</Button>}
      {mode === "new" && (() => {
        // «Save» stands there from the start; until there is something to save it says what is missing.
        const button = <Button type="button" disabled={busy || Boolean(props.saveBlockedReason)} onClick={props.onDone}><Check aria-hidden="true" className={cn(ICON, "mr-1.5")} />{t("admin.exPage.action.save")}</Button>
        return props.saveBlockedReason ? <HoverTooltip text={props.saveBlockedReason} describe="always">{button}</HoverTooltip> : button
      })()}
      {permissions.publish && mode !== "new" && (publishable || props.running === "publish") && (() => {
        const publishing = props.running === "publish"
        const button = <Button type="button" variant={mode === "edit" ? "default" : "outline"} className="general-publish" busy={publishing} busyLabel={t("admin.exPage.action.publishing")} disabled={!publishable || busy || Boolean(props.publishBlockedReason)} onClick={props.onPublish}>{t("admin.exPage.action.publish")}</Button>
        return props.publishBlockedReason ? <HoverTooltip text={props.publishBlockedReason} describe>{button}</HoverTooltip> : button
      })()}
    </div>}
    {created && testAvailable && props.booking && <div className="general-running-test">
      <span>{t("exercises.start.own", { range: formatBookingRange(props.booking.From, props.booking.To) })}</span>
      <Button type="button" variant="outline" onClick={props.onCancelBooking}>{t("exercises.book.cancelShort")}</Button>
    </div>}
    {created && testAvailable && props.activeTestUntil && props.onOpenTest && <div className="general-running-test">
      <span>{t("admin.exPage.test.running", { time: new Date(props.activeTestUntil).toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit" }) })}</span>
      <Button type="button" variant="outline" onClick={props.onOpenTest}>{t("admin.exPage.test.open")}</Button>
    </div>}
  </header>
}

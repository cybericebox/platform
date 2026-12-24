"use client"

/**
 * Email block-template editor page.
 *
 * Route: /notifications/templates/email/detail?id=<uuid>
 * No dynamic [id] segment — compatible with Next.js static export.
 *
 * Layout:
 *   Left  — Subject (VariableRichText dotted), Preheader, BlockEditor body,
 *            STYLING section (4 ColorPickers + 2 numeric inputs)
 *   Right — EmailPreview (live, backend-rendered from current form state)
 *
 * Status rules:
 *   draft       → editable; Save + Publish buttons shown
 *   published   → READ-ONLY; edit into a new draft
 *   unpublished → READ-ONLY; restore as a new draft
 *   (new)       → editable; Save button; type selector visible
 */

import { useT } from "@/i18n/useT"
import { CONTROL_SHAPE } from "@/components/ui/control"
import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import Link from "next/link"
import { Send, Trash2 } from "lucide-react"
import { localizedError, errorOr } from "@/i18n/apiError"
import { FieldValidation } from "@/components/ui/field-validation"
import { LoadingArea } from "@/components/ui/spinner"
import { LoadError } from "@/components/ui/load-error"
import { ApiError } from "@/api/client"
import { NotFoundBlock } from "@/components/ErrorPage"
import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { NoAccess } from "@/components/rbac/NoAccess"
import { TestNotificationModal } from "@/components/notifications/editor/TestNotificationModal"
import { TemplateVersions } from "@/components/notifications/editor/TemplateVersions"
import {
  getEmailTemplate,
  listEmailTemplates,
  createEmailTemplate,
  updateEmailTemplate,
  publishEmailTemplate,
  deleteEmailTemplate,
  rollbackEmailTemplate,
  listBlockPresets,
  createBlockPreset,
} from "@/api/notifications/emailTemplates"
import type {
  EmailTemplate,
  BlockPreset,
} from "@/api/notifications/emailTemplates"
import type { EmailBodyBlock, PresetBlock } from "@/components/notifications/editor/emailBlocks"
import { BlockEditor } from "@/components/notifications/editor/BlockEditor"
import { EmailFooterEditor } from "@/components/notifications/editor/EmailFooterEditor"
import { VariableRichText } from "@/components/notifications/editor/VariableRichText"
import { NotificationPreview } from "@/components/notifications/editor/NotificationPreview"
import { templateFieldError } from "@/components/notifications/editor/templateValidation"
import { ColorPicker } from "@/components/notifications/editor/ColorPicker"
import { useNotificationTypes } from "@/components/notifications/templateTypes"
import { notifTypeLabel } from "@/utils/notifType"
import { SelectMenu } from "@/components/ui/select-menu"
import { StatusPill } from "@/components/notifications/StatusPill"
import { statusLabelKey } from "@/lib/templateStatus"
import { useRole } from "@/lib/useRole"
import { sameTemplateValue } from "@/lib/templateEditorState"
import { SaveButton } from "@/components/ui/save-button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { PageHeader } from "@/components/ui/page-header"
import { FieldHelp } from "@/components/ui/field-help"
import { toast } from "@/components/ui/toast"

// ── Detail inner component (needs Suspense for useSearchParams) ───────────────

function effectiveStyling(styling: Record<string, unknown>) {
  return {
    ...styling,
    cta_bg_color: styling.cta_bg_color ?? "theme:accent",
    cta_text_color: styling.cta_text_color ?? "theme:on_accent",
    text_color: styling.text_color ?? "#333333",
    heading_color: styling.heading_color ?? "theme:brand",
    cta_border_radius: parseInt(String(styling.cta_border_radius ?? "4px"), 10) || 0,
    cta_font_size: parseInt(String(styling.cta_font_size ?? "14px"), 10) || 14,
  }
}

function Detail({ id, initialType = "" }: { id: string; initialType?: string }) {
  const t = useT()
  const router = useRouter()
  const canWrite = useRole().can("notifications.templates.write")

  // ── Remote state ──────────────────────────────────────────────────────────
  const [template, setTemplate] = useState<EmailTemplate | null>(null)
  const [loading, setLoading] = useState(Boolean(id))
  const [notFound, setNotFound] = useState(false)
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null)
  const [busyAction, setBusyAction] = useState<"" | "save" | "publish" | "rollback" | "edit" | "delete">("")
  const busy = busyAction !== ""
  const [versionRevision, setVersionRevision] = useState(0)
  const [bodyError, setBodyError] = useState("")
  const [stylingError, setStylingError] = useState("")
  const [publishOpen, setPublishOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  // ── Load nonce — incremented whenever we (re)populate form from server data ──
  // Changing this causes mount-initialized editors (VariableRichText, BlockEditor)
  // to remount so they pick up the new initial value instead of showing stale content.
  const [loadNonce, setLoadNonce] = useState(0)

  // ── Test modal state ──────────────────────────────────────────────────────
  const [testOpen, setTestOpen] = useState(false)
  // Stable channels array — avoids passing a new [] literal on every render which
  // would cause TestNotificationModal's seed effect to re-run mid-session.
  const testChannels = useMemo(() => ["email"], [])

  // ── Form state (source of truth after first load) ─────────────────────────
  const [notificationType, setNotificationType] = useState(initialType)
  const [subject, setSubject] = useState("")
  const [preheader, setPreheader] = useState("")
  const [body, setBody] = useState<EmailBodyBlock[]>([])
  const [styling, setStyling] = useState<Record<string, unknown>>({})
  const footer = body.find((block): block is PresetBlock => block.type === "preset" && block.placement === "footer")
  const bodyContent = body.filter((block) => !(block.type === "preset" && block.placement === "footer"))

  function setBodyContent(blocks: EmailBodyBlock[]) {
    setBody(footer ? [...blocks, footer] : blocks)
  }

  function setFooter(id: string) {
    const selected = presets.find((preset) => preset.ID === id)
    setBody(selected ? [...bodyContent, { type: "preset", preset_id: selected.ID, name: selected.Name, placement: "footer" }] : bodyContent)
  }

  // ── Presets ───────────────────────────────────────────────────────────────
  const [presets, setPresets] = useState<BlockPreset[]>([])

  // ── Notification type catalog ─────────────────────────────────────────────
  const notifTypes = useNotificationTypes()

  // ── Load template (once, on id change) ───────────────────────────────────
  const load = useCallback(() => {
    if (!id) {
      // New template — nothing to fetch, just show blank form
      return
    }
    getEmailTemplate(id)
      .then((tpl) => {
        setTemplate(tpl)
        setNotificationType(tpl.NotificationType)
        setSubject(tpl.Subject)
        setPreheader(tpl.Preheader)
        setBody(tpl.Body)
        setStyling(tpl.Styling)
        setLoadNonce((n) => n + 1)
      })
      .catch((cause) => { if (cause instanceof ApiError && cause.status === 404) setNotFound(true); else setLoadError({ cause }) })
      .finally(() => setLoading(false))
  }, [id])

  useEffect(() => { load() }, [load])

  // Load block presets once
  useEffect(() => {
    listBlockPresets()
      .then(setPresets)
      .catch(() => {/* non-fatal */})
  }, [])

  // ── Derived: variables for email channel (for the current type) ───────────
  const emailVariables = useMemo(() => {
    const entry = notifTypes.find((nt) => nt.Type === notificationType)
    if (!entry || !entry.Channels.includes("email")) return []
    return entry.Variables.map((v) => ({ name: v.Name, description: v.Description, example: v.Default }))
  }, [notifTypes, notificationType])

  // ── Styling helpers ───────────────────────────────────────────────────────
  function setStylingKey(key: string, val: unknown) {
    setStylingError("")
    setStyling((prev) => ({ ...prev, [key]: val }))
  }

  const ctaBgColor    = (styling.cta_bg_color     as string  | undefined) ?? "theme:accent"
  const ctaTextColor  = (styling.cta_text_color   as string  | undefined) ?? "theme:on_accent"
  const textColor     = (styling.text_color        as string  | undefined) ?? "#333333"
  const headingColor  = (styling.heading_color     as string  | undefined) ?? "theme:brand"
  const ctaBorderRadius = parseInt(String(styling.cta_border_radius ?? '4px'), 10) || 0
  const ctaFontSize   = parseInt(String(styling.cta_font_size ?? '14px'), 10) || 14

  // ── Actions ───────────────────────────────────────────────────────────────

  function showFieldError(cause: unknown): boolean {
    if (!(cause instanceof ApiError)) return false
    if (cause.code === 20212) setStylingError(localizedError(cause))
    else if (cause.code === 20213 || cause.code === 20214 || cause.code === 20215) setBodyError(localizedError(cause))
    else return false
    setPublishOpen(false)
    return true
  }

  async function handleSave() {
    if (busy || !isDirty || !notificationType) return
    setBusyAction("save")
    try {
      if (!template?.ID) {
        // Create new
        const created = await createEmailTemplate({
          NotificationType: notificationType,
          Subject: subject,
          Preheader: preheader,
          Body: body,
          Styling: styling,
        })
        setTemplate(created)
        setVersionRevision((value) => value + 1)
        router.replace(`/notifications/templates/email/detail?id=${created.ID}`)
        toast.success(t("admin.notif.tpl.created"))
      } else {
        // Update existing draft
        const updated = await updateEmailTemplate(template.ID, {
          Subject: subject,
          Preheader: preheader,
          Body: body,
          Styling: styling,
        })
        setTemplate(updated)
        setVersionRevision((value) => value + 1)
        toast.success(t("admin.notif.tpl.saved"))
      }
    } catch (cause) {
      if (!showFieldError(cause)) toast.error(errorOr(cause, t("admin.notif.tpl.saveError")))
    } finally {
      setBusyAction("")
    }
  }

  async function handleDelete() {
    if (!template || template.Status !== "draft" || busy) return
    setBusyAction("delete")
    try {
      await deleteEmailTemplate(template.ID)
      toast.success(t("admin.notif.tpl.draftDeleted"))
      router.replace("/notifications/templates/email")
    } catch (cause) {
      toast.error(errorOr(cause, t("admin.notif.tpl.deleteError")))
    } finally {
      setBusyAction("")
      setDeleteOpen(false)
    }
  }

  async function handlePublish() {
    if (!template || template.Status !== "draft" || isDirty || busy) return
    setBusyAction("publish")
    try {
      const updated = await publishEmailTemplate(template.ID)
      setTemplate(updated)
      setVersionRevision((value) => value + 1)
      toast.success(t("admin.notif.tpl.published"))
    } catch (cause) {
      if (!showFieldError(cause)) toast.error(errorOr(cause, t("admin.notif.tpl.saveError")))
    } finally {
      setBusyAction("")
    }
  }

  async function handleRollback(sourceId: string): Promise<boolean> {
    if (!template) return false
    setBusyAction("rollback")
    try {
      const updated = await rollbackEmailTemplate(sourceId)
      setTemplate(updated)
      setVersionRevision((value) => value + 1)
      // Re-sync form state from the rolled-back template
      setSubject(updated.Subject)
      setPreheader(updated.Preheader)
      setBody(updated.Body)
      setStyling(updated.Styling)
      setLoadNonce((n) => n + 1)
      router.replace(`/notifications/templates/email/detail?id=${updated.ID}`)
      toast.success(t("admin.notif.tpl.restored"))
      return true
    } catch (cause) {
      toast.error(errorOr(cause, t("admin.notif.tpl.saveError")))
      return false
    } finally {
      setBusyAction("")
    }
  }

  // handleEdit is the non-destructive edit entry for a published/unpublished
  // template: open this type's draft, creating a copy of the current content if
  // no draft exists yet. The published version stays live until the draft is
  // published — unlike Rollback, which takes it offline.
  async function handleEdit() {
    if (!template) return
    setBusyAction("edit")
    try {
      const existing = await listEmailTemplates({ type: template.NotificationType, status: "draft" })
      const draft = existing.Templates[0] ?? await createEmailTemplate({
        NotificationType: template.NotificationType,
        Subject: subject,
        Preheader: preheader,
        Body: body,
        Styling: styling,
      })
      router.replace(`/notifications/templates/email/detail?id=${draft.ID}`)
      toast.success(t("admin.notif.tpl.draftOpened"))
    } catch (cause) {
      toast.error(errorOr(cause, t("admin.notif.tpl.saveError")))
    } finally {
      setBusyAction("")
    }
  }

  async function handleSavePreset(blocks: EmailBodyBlock[], name: string) {
    await createBlockPreset({ Name: name, Description: "", Blocks: blocks })
    const fresh = await listBlockPresets()
    setPresets(fresh)
    toast.success(t("admin.notif.editor.presetSaved"))
  }

  async function handleCreateFooter(name: string, blocks: EmailBodyBlock[]) {
    const created = await createBlockPreset({ Name: name, Description: t("admin.notif.editor.footer"), Blocks: blocks })
    setPresets((current) => [...current, created])
    setBody([...bodyContent, { type: "preset", preset_id: created.ID, name: created.Name, placement: "footer" }])
  }

  // ── Render states ─────────────────────────────────────────────────────────

  if (loading) {
    return (
      <LoadingArea className="frost-panel frost-in h-full rounded-lg" label={t("admin.loading")} />
    )
  }

  if (loadError) {
    return (
      <div className="frost-panel frost-in flex h-full flex-col rounded-lg p-8">
        <Link href="/notifications/templates/email" className="text-sm text-primary hover:underline">{t("admin.notif.back.emailTemplates")}</Link>
        <LoadError error={loadError.cause} className="flex-1" onRetry={() => { setLoadError(null); setLoading(true); load() }} />
      </div>
    )
  }

  if (notFound) {
    return (
      <div className="frost-panel frost-in flex h-full flex-col rounded-lg p-8">
        <NotFoundBlock title={t("admin.notif.tpl.notFound")} />
      </div>
    )
  }

  const isNew      = !template?.ID
  const isReadOnly = !canWrite || template?.Status === "published" || template?.Status === "unpublished"
  const isDraft    = template?.Status === "draft"
  const isDirty = template
    ? subject !== template.Subject || preheader !== template.Preheader
      || !sameTemplateValue(body, template.Body) || !sameTemplateValue(effectiveStyling(styling), effectiveStyling(template.Styling))
    : Boolean(notificationType)

  // ── Main layout ───────────────────────────────────────────────────────────

  return (
    <div className="frost-panel frost-in rounded-lg p-6">

      <PageHeader
        crumbs={[
          { label: t("admin.notif.tpl.email"), href: "/notifications/templates/email" },
          { label: notificationType ? notifTypeLabel(notificationType) : t("admin.notif.tpl.choose") },
        ]}
        title={notificationType ? notifTypeLabel(notificationType) : t("admin.notif.tpl.choose")}
        sub={template ? <StatusPill status={template.Status} label={t(statusLabelKey(template.Status))} /> : undefined}
        actions={<>
          {/* Send test: shown when a template is loaded */}
          {template !== null && canWrite && (
            <Button variant="outline" onClick={() => setTestOpen(true)}>
              <Send aria-hidden className="mr-2 h-4 w-4" />
              {t("admin.notif.test.button")}
            </Button>
          )}
          {/* Save becomes the primary action only when there are local changes. */}
          {!isReadOnly && (
            <SaveButton dirty={isDirty} onClick={() => void handleSave()} busy={busyAction === "save"} disabled={busy || !notificationType}>
              {t("admin.notif.tpl.save")}
            </SaveButton>
          )}
          {/* Only a saved draft can be published. */}
          {isDraft && !isDirty && canWrite && (
            <Button onClick={() => setPublishOpen(true)} disabled={busy}>
              {t("admin.notif.tpl.publish")}
            </Button>
          )}
          {/* A saved draft can be discarded; the published version stays live. */}
          {isDraft && !isNew && canWrite && (
            <Button variant="outline" onClick={() => setDeleteOpen(true)} disabled={busy}>
              <Trash2 aria-hidden className="mr-2 h-4 w-4" />
              {t("admin.notif.tpl.deleteDraft")}
            </Button>
          )}
          {/* Edit: published/unpublished → open (or create) the type's draft */}
          {canWrite && isReadOnly && (
            <Button onClick={() => void handleEdit()} busy={busyAction === "edit"} busyLabel={t("busy.opening")} disabled={busy}>
              {t("admin.notif.tpl.edit")}
            </Button>
          )}
        </>}
      />

      {/* ── Read-only notice: one orange warning under the header ── */}
      {template && isReadOnly && (
        <Alert variant="warning" data-testid="body-readonly" className="mb-5">
          {t("admin.notif.tpl.readonlyHint")}
        </Alert>
      )}

      {template && <TemplateVersions channel="email" notificationType={template.NotificationType} currentId={template.ID}
        canWrite={canWrite} dirty={isDirty} busy={busy} refreshKey={versionRevision} onRestore={handleRollback} />}

      {/* ── Type selector (new template only) ── */}
      {isNew && (
        <div className="mb-4">
          <label className="mb-1 block text-sm font-medium text-foreground">
            {t("admin.notif.tpl.type")}
          </label>
          <SelectMenu
            value={notificationType}
            onChange={setNotificationType}
            placeholder={t("admin.notif.tpl.choose")}
            options={notifTypes
              .filter((nt) => nt.Channels.includes("email"))
              .map((nt) => ({ value: nt.Type, label: notifTypeLabel(nt.Type) }))}
          />
        </div>
      )}

      {/* ── Two-column editor layout ── */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(400px,45%)]">

        {/* ── Left column: editor fields ── */}
        <div className="space-y-5 min-w-0">


          {/* Subject */}
          <div>
            <label className="mb-1 block text-sm font-medium text-foreground">
              {t("admin.notif.tpl.subject")}
            </label>
            <div
              data-testid="subject-wrapper"
              {...(isReadOnly ? { inert: true } : {})}
              
            >
              <VariableRichText
                key={`subject-${loadNonce}`}
                error={templateFieldError(subject, emailVariables)}
                value={subject}
                onChange={setSubject}
                variables={emailVariables}
                placeholder={t("admin.notif.tpl.subject")}
                dotted
              />
            </div>
          </div>

          {/* Preheader */}
          <div>
            <label className="mb-1 block text-sm font-medium text-foreground">
              {t("admin.notif.tpl.preheader")}
            </label>
            <div
              data-testid="preheader-wrapper"
              {...(isReadOnly ? { inert: true } : {})}
              
            >
              <VariableRichText
                key={`preheader-${loadNonce}`}
                error={templateFieldError(preheader, emailVariables)}
                value={preheader}
                onChange={setPreheader}
                variables={emailVariables}
                placeholder={t("admin.notif.tpl.preheader")}
                dotted
              />
            </div>
          </div>

          {/* Body */}
          <div>
            {!isReadOnly && <label className="mb-2 block text-sm font-medium text-foreground">
              {t("admin.notif.tpl.body")}
            </label>}
            {isReadOnly ? null : (
              <BlockEditor
                key={`body-${loadNonce}`}
                error={bodyError || templateFieldError(bodyContent, emailVariables)}
                value={bodyContent}
                onChange={(value) => { setBodyError(""); setBodyContent(value) }}
                variables={emailVariables}
                presets={presets}
                onSavePreset={handleSavePreset}
              />
            )}
          </div>

          <EmailFooterEditor presetId={footer?.preset_id ?? ""} presets={presets} variables={emailVariables}
            readOnly={isReadOnly} onSelect={setFooter} onCreate={handleCreateFooter} />

          {/* Styling */}
          <div>
            <div className="mb-3 flex items-center gap-1.5">
              <span className="text-sm font-semibold text-foreground">{t("admin.notif.tpl.styling")}</span>
              <FieldHelp text={t("admin.notif.editor.advancedStylingHelp")} />
            </div>
            <FieldValidation label={t("admin.notif.tpl.styling")} error={stylingError}><div
              data-testid="styling-wrapper"
              {...(isReadOnly ? { inert: true } : {})}
              className={`grid grid-cols-2 gap-4`}
            >
              <ColorPicker
                label={t("admin.notif.editor.ctaBackground")}
                value={ctaBgColor}
                onChange={(v) => setStylingKey("cta_bg_color", v)}
              />
              <ColorPicker
                label={t("admin.notif.editor.ctaText")}
                value={ctaTextColor}
                onChange={(v) => setStylingKey("cta_text_color", v)}
              />
              <ColorPicker
                label={t("admin.notif.editor.textColor")}
                value={textColor}
                onChange={(v) => setStylingKey("text_color", v)}
              />
              <ColorPicker
                label={t("admin.notif.editor.headingColor")}
                value={headingColor}
                onChange={(v) => setStylingKey("heading_color", v)}
              />
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {t("admin.notif.editor.ctaBorderRadius")}
                </span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={ctaBorderRadius}
                  onChange={(e) =>
                    setStylingKey("cta_border_radius", `${parseInt(e.target.value, 10) || 0}px`)
                  }
                  disabled={isReadOnly}
                  aria-label={t("admin.notif.editor.ctaBorderRadius")}
                  className="w-20 rounded-md border border-border bg-secondary/40 px-2 py-1 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-60"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {t("admin.notif.editor.ctaFontSize")}
                </span>
                <input
                  type="number"
                  min={8}
                  max={48}
                  value={ctaFontSize}
                  onChange={(e) =>
                    setStylingKey("cta_font_size", `${parseInt(e.target.value, 10) || 14}px`)
                  }
                  disabled={isReadOnly}
                  aria-label={t("admin.notif.editor.ctaFontSize")}
                  className="w-20 rounded-md border border-border bg-secondary/40 px-2 py-1 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-60"
                />
              </label>
              <details className="col-span-2 rounded-md border border-border p-3">
                <summary className="cursor-pointer text-sm font-medium text-foreground">{t("admin.notif.editor.advancedStyling")}</summary>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                    {t("admin.notif.editor.fontFamily")}
                    <select value={String(styling.font_family ?? "sans-serif")} onChange={(e) => setStylingKey("font_family", e.target.value)}
                      className={`${CONTROL_SHAPE} px-2 text-foreground`}>
                      <option value="sans-serif">{t("admin.notif.editor.fontSansSerif")}</option>
                      <option value="Arial, sans-serif">Arial</option>
                      <option value="Georgia, serif">Georgia</option>
                      <option value="Verdana, sans-serif">Verdana</option>
                    </select>
                  </label>
                  {([
                    ["text_font_size", "admin.notif.editor.textFontSize", "14px", 8, 32, "px"],
                    ["text_line_height", "admin.notif.editor.textLineHeight", "1.5", 1, 3, ""],
                    ["heading_line_height", "admin.notif.editor.headingLineHeight", "1.3", 1, 3, ""],
                    ["paragraph_bottom_margin", "admin.notif.editor.paragraphSpacing", "12px", 0, 64, "px"],
                    ["heading_top_margin", "admin.notif.editor.headingTopSpacing", "16px", 0, 64, "px"],
                    ["heading_bottom_margin", "admin.notif.editor.headingBottomSpacing", "8px", 0, 64, "px"],
                    ["cta_vertical_padding", "admin.notif.editor.buttonVerticalPadding", "10px", 0, 48, "px"],
                    ["cta_horizontal_padding", "admin.notif.editor.buttonHorizontalPadding", "20px", 0, 80, "px"],
                  ] as const).map(([key, label, fallback, min, max, unit]) =>
                    <label key={key} className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                      {t(label)}
                      <input type="number" min={min} max={max} step={unit ? 1 : 0.1}
                        value={parseFloat(String(styling[key] ?? fallback))}
                        onChange={(e) => setStylingKey(key, `${e.target.value}${unit}`)}
                        className={`${CONTROL_SHAPE} px-2 text-foreground`} />
                    </label>,
                  )}
                </div>
              </details>
            </div></FieldValidation>
          </div>
        </div>

        {/* ── Right column: live email preview ── */}
        <div className="min-w-0">
          <div className="mb-2 text-sm font-semibold text-foreground">
            {t("admin.notif.editor.previewTitle")}
          </div>
          <div className="sticky top-4">
            <NotificationPreview email={{
              notificationType, subject, preheader, body, styling,
            }} />
          </div>
        </div>

      </div>

      <ConfirmDialog open={publishOpen} onCancel={() => setPublishOpen(false)}
        busy={busyAction === "publish"} busyLabel={t("busy.publishing")}
        title={t("admin.notif.tpl.publishTitle")}
        description={t("admin.notif.tpl.publishDescription")}
        confirmLabel={t("admin.notif.tpl.publish")}
        onConfirm={() => void handlePublish().finally(() => setPublishOpen(false))} />

      <ConfirmDialog open={deleteOpen} onCancel={() => setDeleteOpen(false)} tone="danger"
        busy={busyAction === "delete"} busyLabel={t("busy.deleting")}
        title={t("admin.notif.tpl.deleteDraftTitle")}
        description={t("admin.notif.tpl.deleteDraftDescription")}
        confirmLabel={t("admin.notif.tpl.deleteDraftConfirm")}
        onConfirm={() => void handleDelete()} />

      {/* ── Test notification modal ── */}
      {template !== null && (
        <TestNotificationModal
          open={testOpen}
          onClose={() => setTestOpen(false)}
          notificationType={template.NotificationType}
          channels={testChannels}
          templateId={template?.ID}
        />
      )}
    </div>
  )
}

// ── Page export (Suspense boundary required for useSearchParams in static export) ──

function RouteDetail() {
  const params = useSearchParams()
  const id = params.get("id") ?? ""
  const initialType = params.get("type") ?? ""
  return <Detail key={`${id}:${initialType}`} id={id} initialType={initialType} />
}

export default function Page() {
  const t = useT()
  return (
    <RequirePermission
      perm="notifications.templates.read"
      fallback={<NoAccess />}
    >
      <Suspense
        fallback={
          <LoadingArea className="frost-panel frost-in h-full rounded-lg" label={t("admin.loading")} />
        }
      >
        <RouteDetail />
      </Suspense>
    </RequirePermission>
  )
}

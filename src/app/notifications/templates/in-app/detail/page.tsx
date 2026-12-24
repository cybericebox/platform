"use client"

/**
 * In-app notification template editor page.
 *
 * Route: /notifications/templates/in-app/detail?id=<uuid>
 * No dynamic [id] segment — compatible with Next.js static export.
 *
 * Layout:
 *   Left  — Title/Body/Link, semantic appearance, optional second action.
 *   Right — InAppPreview (live, fed from current form state)
 *
 * Status rules:
 *   draft       → editable; Save + Publish buttons shown
 *   published   → READ-ONLY; edit into a new draft
 *   unpublished → READ-ONLY; restore as a new draft
 *   (new)       → editable; Save button; type selector visible
 */

import { useT } from "@/i18n/useT"
import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import { FieldValidation } from "@/components/ui/field-validation"
import { useSearchParams, useRouter } from "next/navigation"
import Link from "next/link"
import { Send, Trash2 } from "lucide-react"
import { LoadingArea } from "@/components/ui/spinner"
import { LoadError } from "@/components/ui/load-error"
import { ApiError } from "@/api/client"
import { errorOr } from "@/i18n/apiError"
import { NotFoundBlock } from "@/components/ErrorPage"
import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { NoAccess } from "@/components/rbac/NoAccess"
import { TestNotificationModal } from "@/components/notifications/editor/TestNotificationModal"
import { TemplateVersions } from "@/components/notifications/editor/TemplateVersions"
import {
  getInAppTemplate,
  listInAppTemplates,
  createInAppTemplate,
  updateInAppTemplate,
  publishInAppTemplate,
  deleteInAppTemplate,
  rollbackInAppTemplate,
} from "@/api/notifications/inAppTemplates"
import type { InAppTemplate, InAppAction } from "@/api/notifications/inAppTemplates"
import { VariableRichText } from "@/components/notifications/editor/VariableRichText"
import { InAppBodyEditor } from "@/components/notifications/editor/InAppBodyEditor"
import { NotificationPreview } from "@/components/notifications/editor/NotificationPreview"
import { templateFieldError, validTemplateLink } from "@/components/notifications/editor/templateValidation"
import { popInDuration } from "@/components/user-menus/inboxModel"
import { NotificationAppearancePicker } from "@/components/notifications/editor/NotificationAppearancePicker"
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

function Detail({ id, initialType = "" }: { id: string; initialType?: string }) {
  const t = useT()
  const router = useRouter()
  const canWrite = useRole().can("notifications.templates.write")

  // ── Remote state ──────────────────────────────────────────────────────────
  const [template, setTemplate] = useState<InAppTemplate | null>(null)
  const [loading, setLoading] = useState(Boolean(id))
  const [notFound, setNotFound] = useState(false)
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null)
  const [busyAction, setBusyAction] = useState<"" | "save" | "publish" | "rollback" | "edit" | "delete">("")
  const busy = busyAction !== ""
  const [rejectedLinks, setRejectedLinks] = useState(false)
  const [formError, setFormError] = useState(false)
  const [versionRevision, setVersionRevision] = useState(0)
  const [publishOpen, setPublishOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  // ── Load nonce — incremented whenever we (re)populate form from server data ──
  // Changing this causes mount-initialized editors (VariableRichText) to remount
  // so they pick up the new initial value instead of showing stale content.
  const [loadNonce, setLoadNonce] = useState(0)

  // ── Test modal state ──────────────────────────────────────────────────────
  const [testOpen, setTestOpen] = useState(false)
  // Stable channels array — avoids TestNotificationModal re-seeding on every render
  const testChannels = useMemo(() => ["in_app"], [])

  // ── Form state (source of truth after first load) ─────────────────────────
  const [notificationType, setNotificationType] = useState(initialType)
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [titleEn, setTitleEn] = useState("")
  const [bodyEn, setBodyEn] = useState("")
  // Which language of the two text fields is shown (and previewed).
  const [textLang, setTextLang] = useState<"uk" | "en">("uk")
  const [link, setLink] = useState("")
  const [icon, setIcon] = useState("bell")
  const [tone, setTone] = useState("neutral")
  const [accentColor, setAccentColor] = useState("")
  const [surface, setSurface] = useState("inbox")
  const [autoDismissMs, setAutoDismissMs] = useState<number | null>(null)
  const [dismissible, setDismissible] = useState(true)
  const [actions, setActions] = useState<InAppAction[]>([])

  // ── Notification type catalog ─────────────────────────────────────────────
  const notifTypes = useNotificationTypes()

  // ── Load template (once, on id change) ───────────────────────────────────
  const load = useCallback(() => {
    if (!id) {
      return
    }
    getInAppTemplate(id)
      .then((tpl) => {
        setTemplate(tpl)
        setNotificationType(tpl.NotificationType)
        setTitle(tpl.Title)
        setBody(tpl.Body)
        setTitleEn(tpl.TitleEn)
        setBodyEn(tpl.BodyEn)
        setLink(tpl.Link)
        setIcon(tpl.Icon)
        setTone(tpl.Tone)
        setAccentColor(tpl.AccentColor)
        setSurface(tpl.Surface)
        setAutoDismissMs(tpl.AutoDismissMs == null ? null : popInDuration(tpl.AutoDismissMs))
        setDismissible(tpl.Dismissible ?? true)
        setActions(tpl.Actions)
        setLoadNonce((n) => n + 1)
      })
      .catch((cause) => { if (cause instanceof ApiError && cause.status === 404) setNotFound(true); else setLoadError({ cause }) })
      .finally(() => setLoading(false))
  }, [id])

  useEffect(() => { load() }, [load])

  // ── Derived: variables for in_app channel (for the current type) ──────────
  const inAppVariables = useMemo(() => {
    const entry = notifTypes.find((nt) => nt.Type === notificationType)
    if (!entry || !entry.Channels.includes("in_app")) return []
    return entry.Variables.map((v) => ({ name: v.Name, description: v.Description, example: v.Default }))
  }, [notifTypes, notificationType])

  // ── Derived: preview values (each variable's Default from catalog) ─────────
  const previewValues = useMemo(() => {
    const entry = notifTypes.find((nt) => nt.Type === notificationType)
    if (!entry) return {}
    return Object.fromEntries(entry.Variables.map((v) => [v.Name, v.Default]))
  }, [notifTypes, notificationType])

  // ── Actions ───────────────────────────────────────────────────────────────

  function showLinkErrors(cause: unknown): boolean {
    if (!(cause instanceof ApiError) || cause.code !== 20225 || (validTemplateLink(link) && actions.every((action) => validTemplateLink(action.href)))) return false
    setRejectedLinks(true)
    setPublishOpen(false)
    return true
  }

  async function handleSave() {
    if (busy || !isDirty || !notificationType) return
    if (actions.length > 1 || actions.some((action) => !action.label.trim() || !/^(https?:\/\/|mailto:|\/(?!\/)|#)/i.test(action.href.trim()) || action.href.includes("{{"))) {
      setFormError(true)
      return
    }
    setFormError(false)
    setBusyAction("save")
    try {
      const payload = {
        Title:         title,
        Body:          body,
        TitleEn:       titleEn,
        BodyEn:        bodyEn,
        Link:          link,
        Icon:          icon,
        Tone:          tone,
        AccentColor:   accentColor,
        Surface:       surface,
        AutoDismissMs: autoDismissMs,
        Dismissible:   dismissible,
        Actions:       actions,
      }
      if (!template?.ID) {
        // Create new
        const created = await createInAppTemplate({
          NotificationType: notificationType,
          ...payload,
        })
        setTemplate(created)
        setVersionRevision((value) => value + 1)
        router.replace(`/notifications/templates/in-app/detail?id=${created.ID}`)
        toast.success(t("admin.notif.tpl.created"))
      } else {
        // Update existing draft
        const updated = await updateInAppTemplate(template.ID, payload)
        setTemplate(updated)
        setVersionRevision((value) => value + 1)
        toast.success(t("admin.notif.tpl.saved"))
      }
    } catch (cause) {
      if (!showLinkErrors(cause)) toast.error(errorOr(cause, t("admin.notif.tpl.saveError")))
    } finally {
      setBusyAction("")
    }
  }

  async function handleDelete() {
    if (!template || template.Status !== "draft" || busy) return
    setBusyAction("delete")
    try {
      await deleteInAppTemplate(template.ID)
      toast.success(t("admin.notif.tpl.draftDeleted"))
      router.replace("/notifications/templates/in-app")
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
      const updated = await publishInAppTemplate(template.ID)
      setTemplate(updated)
      setVersionRevision((value) => value + 1)
      toast.success(t("admin.notif.tpl.published"))
    } catch (cause) {
      if (!showLinkErrors(cause)) toast.error(errorOr(cause, t("admin.notif.tpl.saveError")))
    } finally {
      setBusyAction("")
    }
  }

  async function handleRollback(sourceId: string): Promise<boolean> {
    if (!template) return false
    setBusyAction("rollback")
    try {
      const updated = await rollbackInAppTemplate(sourceId)
      setTemplate(updated)
      setVersionRevision((value) => value + 1)
      // Re-sync form state from the rolled-back template
      setTitle(updated.Title)
      setBody(updated.Body)
      setTitleEn(updated.TitleEn)
      setBodyEn(updated.BodyEn)
      setLink(updated.Link)
      setIcon(updated.Icon)
      setTone(updated.Tone)
      setAccentColor(updated.AccentColor)
      setSurface(updated.Surface)
      setAutoDismissMs(updated.AutoDismissMs == null ? null : popInDuration(updated.AutoDismissMs))
      setDismissible(updated.Dismissible ?? true)
      setActions(updated.Actions)
      setLoadNonce((n) => n + 1)
      router.replace(`/notifications/templates/in-app/detail?id=${updated.ID}`)
      toast.success(t("admin.notif.tpl.restored"))
      return true
    } catch (cause) {
      toast.error(errorOr(cause, t("admin.notif.tpl.saveError")))
      return false
    } finally {
      setBusyAction("")
    }
  }

  // handleEdit opens this type's draft for a published/unpublished template,
  // creating a copy of the current content if no draft exists. The published
  // version stays live until the draft is published (unlike Rollback).
  async function handleEdit() {
    if (!template) return
    setBusyAction("edit")
    try {
      const existing = await listInAppTemplates({ type: template.NotificationType, status: "draft" })
      const draft = existing.Templates[0] ?? await createInAppTemplate({
        NotificationType: template.NotificationType,
        Title:         title,
        Body:          body,
        TitleEn:       titleEn,
        BodyEn:        bodyEn,
        Link:          link,
        Icon:          icon,
        Tone:          tone,
        AccentColor:   accentColor,
        Surface:       surface,
        AutoDismissMs: autoDismissMs,
        Dismissible:   dismissible,
        Actions:       actions,
      })
      router.replace(`/notifications/templates/in-app/detail?id=${draft.ID}`)
      toast.success(t("admin.notif.tpl.draftOpened"))
    } catch (cause) {
      toast.error(errorOr(cause, t("admin.notif.tpl.saveError")))
    } finally {
      setBusyAction("")
    }
  }

  // ── Actions helpers ───────────────────────────────────────────────────────

  function addAction() {
    setActions((prev) => [...prev, { label: "", href: "" }])
  }

  function removeAction(i: number) {
    setActions((prev) => prev.filter((_, idx) => idx !== i))
  }

  function updateAction(i: number, field: "label" | "href", value: string) {
    setActions((prev) =>
      prev.map((a, idx) => (idx === i ? { ...a, [field]: value } : a)),
    )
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
        <Link href="/notifications/templates/in-app" className="text-sm text-primary hover:underline">{t("admin.notif.back.inappTemplates")}</Link>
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
    ? title !== template.Title || body !== template.Body || link !== template.Link
      || titleEn !== template.TitleEn || bodyEn !== template.BodyEn
      || icon !== template.Icon || tone !== template.Tone || accentColor !== template.AccentColor
      || surface !== template.Surface || autoDismissMs !== (template.AutoDismissMs == null ? null : popInDuration(template.AutoDismissMs))
      || dismissible !== (template.Dismissible ?? true) || !sameTemplateValue(actions, template.Actions ?? [])
    : Boolean(notificationType)

  // ── Main layout ───────────────────────────────────────────────────────────

  return (
    <div className="frost-panel frost-in rounded-lg p-6">

      <PageHeader
        crumbs={[
          { label: t("admin.notif.tpl.inapp"), href: "/notifications/templates/in-app" },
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

      {template && <TemplateVersions channel="in-app" notificationType={template.NotificationType} currentId={template.ID}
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
            ariaLabel={t("admin.notif.tpl.type")}
            placeholder={t("admin.notif.tpl.choose")}
            options={notifTypes
              .filter((nt) => nt.Channels.includes("in_app"))
              .map((nt) => ({ value: nt.Type, label: notifTypeLabel(nt.Type) }))}
          />
        </div>
      )}

      {/* ── Two-column editor layout ── */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(360px,42%)]">

        {/* ── Left column: editor fields ── */}
        <div className="space-y-5 min-w-0">


          {/* Editable fields wrapper — inert when read-only */}
          <div
            data-testid="fields-wrapper"
            {...(isReadOnly ? { inert: true } : {})}
            className={isReadOnly ? "opacity-60 space-y-5" : "space-y-5"}
          >

            {/* Title and body, in Ukrainian and (optionally) in English */}
            <Tabs value={textLang} onValueChange={(value) => setTextLang(value as "uk" | "en")}>
              <TabsList aria-label={t("admin.notif.tpl.textLanguage")}>
                <TabsTrigger value="uk">{t("lang.uk")}</TabsTrigger>
                <TabsTrigger value="en">{t("lang.en")}</TabsTrigger>
              </TabsList>
              {/* both stay mounted: an editor keeps its text and undo history while the other language is shown */}
              <TabsContent value="uk" forceMount className="mt-4 space-y-5 data-[state=inactive]:hidden">
                {/* Title */}
                <div>
                  <label className="mb-1 block text-sm font-medium text-foreground">
                    {t("admin.notif.tpl.title")}
                  </label>
                  <VariableRichText
                    key={`title-${loadNonce}`}
                    error={templateFieldError(title, inAppVariables)}
                    value={title}
                    onChange={setTitle}
                    variables={inAppVariables}
                    placeholder={t("admin.notif.tpl.title")}
                    dotted
                  />
                </div>

                {/* Body */}
                <div>
                  <label className="mb-1 block text-sm font-medium text-foreground">
                    {t("admin.notif.tpl.body")}
                  </label>
                  <InAppBodyEditor
                    key={`body-${loadNonce}`}
                    error={templateFieldError(body, inAppVariables)}
                    value={body}
                    onChange={setBody}
                    variables={inAppVariables}
                    disabled={isReadOnly}
                  />
                </div>
              </TabsContent>
              <TabsContent value="en" forceMount className="mt-4 space-y-5 data-[state=inactive]:hidden">
                <p className="text-xs text-muted-foreground">{t("admin.notif.tpl.englishHint")}</p>
                {/* Title */}
                <div>
                  <label className="mb-1 block text-sm font-medium text-foreground">
                    {t("admin.notif.tpl.title")}
                  </label>
                  <VariableRichText
                    key={`title-en-${loadNonce}`}
                    error={templateFieldError(titleEn, inAppVariables)}
                    value={titleEn}
                    onChange={setTitleEn}
                    variables={inAppVariables}
                    placeholder={t("admin.notif.tpl.title")}
                    dotted
                  />
                </div>

                {/* Body */}
                <div>
                  <label className="mb-1 block text-sm font-medium text-foreground">
                    {t("admin.notif.tpl.body")}
                  </label>
                  <InAppBodyEditor
                    key={`body-en-${loadNonce}`}
                    error={templateFieldError(bodyEn, inAppVariables)}
                    value={bodyEn}
                    onChange={setBodyEn}
                    variables={inAppVariables}
                    disabled={isReadOnly}
                  />
                </div>
              </TabsContent>
            </Tabs>

            {/* Link */}
            <div>
              <div className="mb-1 flex items-center gap-1.5">
                <label className="block text-sm font-medium text-foreground">{t("admin.notif.tpl.link")}</label>
                <FieldHelp text={t("admin.notif.inapp.linkHelp")} />
              </div>
              <VariableRichText
                key={`link-${loadNonce}`}
                error={rejectedLinks && !validTemplateLink(link) ? t("admin.notif.inapp.linkInvalid") : templateFieldError(link, inAppVariables)}
                value={link}
                onChange={setLink}
                variables={inAppVariables}
                placeholder={t("admin.notif.tpl.link")}
                dotted
              />
            </div>

            <NotificationAppearancePicker icon={icon} tone={tone} accentColor={accentColor}
              onChange={(next) => { setIcon(next.icon); setTone(next.tone); setAccentColor(next.accentColor) }} />

            {surface !== "inbox" && <p className="text-xs text-[var(--ib-warn)]">{t("admin.notif.inapp.legacySurface")}</p>}

            {surface === "inbox" && <div>
              <div className="mb-1 flex items-center gap-1.5">
                <label htmlFor="notification-popin-seconds" className="block text-sm font-medium text-foreground">{t("admin.notif.inapp.autoDismissMs")}</label>
                <FieldHelp text={t("admin.notif.inapp.popInHelp")} />
              </div>
              <input
                id="notification-popin-seconds"
                type="number"
                min="3"
                max="10"
                step="0.5"
                value={autoDismissMs === null ? "" : autoDismissMs / 1000}
                onChange={(event) => {
                  const value = event.target.value
                  if (value === "") { setAutoDismissMs(null); return }
                  const seconds = Number(value)
                  if (Number.isFinite(seconds) && seconds >= 3 && seconds <= 10) {
                    setAutoDismissMs(Math.round(seconds * 1000))
                  }
                }}
                placeholder={t("admin.notif.inapp.autoDismissPlaceholder")}
                className="h-10 w-40 rounded-md border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              />
            </div>}

            {/* Actions */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1.5">
                  <label className="block text-sm font-medium text-foreground">{t("admin.notif.inapp.actions")}</label>
                  <FieldHelp text={t("admin.notif.inapp.actionsHelp")} />
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={addAction}
                  type="button"
                  disabled={actions.length >= 1}
                >
                  {t("admin.notif.inapp.addAction")}
                </Button>
              </div>
              <div className="space-y-2" role="group" aria-label={t("admin.notif.inapp.actions")} aria-invalid={formError && actions.length > 1} aria-describedby={formError && actions.length > 1 ? "inapp-action-count-error" : undefined}>
                {actions.map((action, i) => (
                  <div key={i} className="grid min-w-0 grid-cols-1 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                    <FieldValidation label={t("admin.notif.inapp.actionLabelN", { n: i + 1 })} error={formError && !action.label.trim() ? t("admin.notif.inapp.actionsInvalid") : ""}><input
                      type="text"
                      value={action.label}
                      onChange={(e) => updateAction(i, "label", e.target.value)}
                      placeholder={t("admin.notif.inapp.actionLabel")}
                      aria-label={t("admin.notif.inapp.actionLabelN", { n: i + 1 })}
                      className="min-w-0 w-full rounded-md border border-border bg-secondary/40 px-2 py-1 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    /></FieldValidation>
                    <FieldValidation label={t("admin.notif.inapp.actionHrefN", { n: i + 1 })} error={(formError && (!/^(https?:\/\/|mailto:|\/(?!\/)|#)/i.test(action.href.trim()) || action.href.includes("{{"))) || (rejectedLinks && !validTemplateLink(action.href)) ? t("admin.notif.inapp.actionsInvalid") : ""}><input
                      type="text"
                      value={action.href}
                      onChange={(e) => updateAction(i, "href", e.target.value)}
                      placeholder={t("admin.notif.inapp.actionHref")}
                      aria-label={t("admin.notif.inapp.actionHrefN", { n: i + 1 })}
                      className="min-w-0 w-full rounded-md border border-border bg-secondary/40 px-2 py-1 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    /></FieldValidation>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => removeAction(i)}
                      type="button"
                    >
                      {t("admin.notif.inapp.removeAction")}
                    </Button>
                  </div>
                ))}
                {formError && actions.length > 1 && <p id="inapp-action-count-error" role="alert" className="mt-1 text-xs text-destructive">{t("admin.notif.inapp.actionsInvalid")}</p>}
              </div>
            </div>

          </div>
        </div>

        {/* ── Right column: live in-app preview ── */}
        <div className="min-w-0">
          <div className="mb-2 text-sm font-semibold text-foreground">
            {t("admin.notif.editor.previewInApp")}
          </div>
          <div className="sticky top-4">
            <NotificationPreview inApp={{
              title: (textLang === "en" && titleEn) || title, body: (textLang === "en" && bodyEn) || body, link, icon, tone, accentColor, surface, autoDismissMs, actions, previewValues,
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

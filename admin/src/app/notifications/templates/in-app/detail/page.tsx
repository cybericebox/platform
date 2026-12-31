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

import { OnChange } from "@ui/page/OnChange"
import { useT } from "@/i18n/useT"
import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import Link from "next/link"
import { History, Send, Trash2 } from "lucide-react"
import { LoadingArea } from "@/components/ui/spinner"
import { LoadError } from "@/components/ui/load-error"
import { ApiError } from "@/api/client"
import { errorOr } from "@/i18n/apiError"
import { NotFoundBlock } from "@/components/ErrorPage"
import { Button } from "@/components/ui/button"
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
import { InAppFields } from "@ui/templates/editor/InAppFields"
import { POP_IN_MAX_SECONDS, POP_IN_MIN_SECONDS } from "@ui/templates/editor/inAppOptions"
import { NotificationPreview } from "@/components/notifications/editor/NotificationPreview"
import { templateFieldError, validTemplateLink } from "@/components/notifications/editor/templateValidation"
import { popInDuration } from "@ui/user-menus/inboxModel"
import { useNotificationTypes } from "@/components/notifications/templateTypes"
import { notifTypeLabel } from "@/utils/notifType"
import { SelectMenu } from "@ui/controls/select-menu"
import { StatusPill } from "@/components/notifications/StatusPill"
import { statusLabelKey } from "@/lib/templateStatus"
import { useRole } from "@/lib/useRole"
import { sameTemplateValue } from "@/lib/templateEditorState"
import { SaveButton } from "@/components/ui/save-button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { PageHeader } from "@/components/ui/page-header"
import { PageMenu } from "@/components/ui/page-menu"
import { TemplateFrame } from "@/components/notifications/editor/TemplateFrame"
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
  const [versionsOpen, setVersionsOpen] = useState(false)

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

  const popInError = autoDismissMs !== null && (autoDismissMs < POP_IN_MIN_SECONDS * 1000 || autoDismissMs > POP_IN_MAX_SECONDS * 1000)
    ? t("ui.tpl.inapp.popInHelp", { min: POP_IN_MIN_SECONDS, max: POP_IN_MAX_SECONDS }) : ""

  function showLinkErrors(cause: unknown): boolean {
    if (!(cause instanceof ApiError) || cause.code !== 20225 || (validTemplateLink(link) && actions.every((action) => validTemplateLink(action.href)))) return false
    setRejectedLinks(true)
    setPublishOpen(false)
    return true
  }

  async function handleSave() {
    if (busy || !isDirty || !notificationType || popInError) return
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

  // ── Render states ─────────────────────────────────────────────────────────

  if (loading) {
    return (
      <LoadingArea className="h-full" label={t("admin.loading")} />
    )
  }

  if (loadError) {
    return (
      <div className="flex h-full flex-col">
        <Link href="/notifications/templates/in-app" className="text-sm text-primary hover:underline">{t("admin.notif.back.inappTemplates")}</Link>
        <LoadError error={loadError.cause} className="flex-1" onRetry={() => { setLoadError(null); setLoading(true); load() }} />
      </div>
    )
  }

  if (notFound) {
    return (
      <div className="flex h-full flex-col">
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
    <TemplateFrame header={<PageHeader onTitleLine="always"
        crumbs={[
          { label: t("ui.notif.menu.templates"), href: "/notifications/templates/in-app" },
          { label: notificationType ? notifTypeLabel(notificationType) : t("admin.notif.tpl.choose") },
        ]}
        title={notificationType ? notifTypeLabel(notificationType) : t("admin.notif.tpl.choose")}
        badge={template ? <StatusPill status={template.Status} label={t(statusLabelKey(template.Status))} /> : undefined}
        help={template && canWrite && isReadOnly ? t("admin.notif.tpl.readonlyHint") : undefined}
        actions={<>
          {/* Save becomes the primary action only when there are local changes. */}
          {!isReadOnly && (
            <OnChange dirty={isDirty || busyAction === "save"}>
              <Button type="button" variant="outline" disabled={busy} onClick={() => load()}>{t("admin.settings.cancel")}</Button>
              <SaveButton dirty={isDirty} onClick={() => void handleSave()} busy={busyAction === "save"} disabled={busy || !notificationType}>
                {t("admin.notif.tpl.save")}
              </SaveButton>
            </OnChange>
          )}
          <PageMenu items={[
            template !== null && canWrite && { label: t("admin.notif.test.button"), icon: Send, onSelect: () => setTestOpen(true) },
            template !== null && { label: t("admin.notif.versions.title"), icon: History, onSelect: () => setVersionsOpen(true) },
            isDraft && canWrite && { label: t("admin.notif.tpl.deleteDraft"), icon: Trash2, danger: true, onSelect: () => setDeleteOpen(true) },
          ]} />
          {/* Only a saved draft can be published. */}
          {isDraft && !isDirty && canWrite && (
            <Button onClick={() => setPublishOpen(true)} disabled={busy}>
              {t("admin.notif.tpl.publish")}
            </Button>
          )}
          {/* Edit: published/unpublished → open (or create) the type's draft */}
          {canWrite && isReadOnly && (
            <Button onClick={() => void handleEdit()} busy={busyAction === "edit"} busyLabel={t("busy.opening")} disabled={busy}>
              {t("admin.notif.tpl.edit")}
            </Button>
          )}
        </>}
      />}
      form={isReadOnly ? null : <div className="space-y-5">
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




          <InAppFields
            editorKey={loadNonce}
            textLang={textLang}
            onTextLang={setTextLang}
            variables={inAppVariables}
            disabled={isReadOnly}
            value={{ Title: title, Body: body, TitleEn: titleEn, BodyEn: bodyEn, Link: link, Icon: icon, Tone: tone, AccentColor: accentColor, AutoDismissMs: autoDismissMs, Actions: actions }}
            onChange={(patch) => {
              if (patch.Title !== undefined) setTitle(patch.Title)
              if (patch.Body !== undefined) setBody(patch.Body)
              if (patch.TitleEn !== undefined) setTitleEn(patch.TitleEn)
              if (patch.BodyEn !== undefined) setBodyEn(patch.BodyEn)
              if (patch.Link !== undefined) setLink(patch.Link)
              if (patch.Icon !== undefined) setIcon(patch.Icon)
              if (patch.Tone !== undefined) setTone(patch.Tone)
              if (patch.AccentColor !== undefined) setAccentColor(patch.AccentColor)
              if (patch.AutoDismissMs !== undefined) setAutoDismissMs(patch.AutoDismissMs)
              if (patch.Actions !== undefined) setActions(patch.Actions)
            }}
            popIn={surface === "inbox"}
            popInNote={surface !== "inbox" ? t("admin.notif.inapp.legacySurface") : undefined}
            errors={{
              title: templateFieldError(title, inAppVariables),
              body: templateFieldError(body, inAppVariables),
              titleEn: templateFieldError(titleEn, inAppVariables),
              bodyEn: templateFieldError(bodyEn, inAppVariables),
              link: rejectedLinks && !validTemplateLink(link) ? t("admin.notif.inapp.linkInvalid") : templateFieldError(link, inAppVariables),
              popIn: popInError,
              action: formError && actions.length > 1 ? t("admin.notif.inapp.actionsInvalid") : "",
              actions: actions.map((action) => ({
                label: formError && !action.label.trim() ? t("admin.notif.inapp.actionsInvalid") : "",
                href: (formError && (!/^(https?:\/\/|mailto:|\/(?!\/)|#)/i.test(action.href.trim()) || action.href.includes("{{"))) || (rejectedLinks && !validTemplateLink(action.href)) ? t("admin.notif.inapp.actionsInvalid") : "",
              })),
            }}
          />
      </div>}
      preview={<NotificationPreview inApp={{
              title: (textLang === "en" && titleEn) || title, body: (textLang === "en" && bodyEn) || body, link, icon, tone, accentColor, surface, autoDismissMs, actions, previewValues,
            }} />}>
      {template && <TemplateVersions channel="in-app" notificationType={template.NotificationType} currentId={template.ID} open={versionsOpen} onOpenChange={setVersionsOpen}
        canWrite={canWrite} dirty={isDirty} busy={busy} refreshKey={versionRevision} onRestore={handleRollback} />}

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
    </TemplateFrame>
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
          <LoadingArea className="h-full" label={t("admin.loading")} />
        }
      >
        <RouteDetail />
      </Suspense>
    </RequirePermission>
  )
}

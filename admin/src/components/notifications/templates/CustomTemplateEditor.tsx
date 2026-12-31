"use client"
import { useT } from "@/i18n/useT"
import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Trash2 } from "lucide-react"
import { localizedError } from "@/i18n/apiError"
import { getBroadcastTemplate, updateBroadcastTemplate, createBroadcastTemplate, deleteBroadcastTemplate, type BroadcastTemplate } from "@/api/notifications/broadcastTemplates"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { PageHeader } from "@/components/ui/page-header"
import { PageMenu } from "@/components/ui/page-menu"
import { TemplateFrame } from "@/components/notifications/editor/TemplateFrame"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { BroadcastMessageFields, BroadcastMessagePreview } from "@/components/notifications/broadcast/BroadcastMessageFields"
import { TemplateNameField, templateSaveError } from "@/components/notifications/broadcast/SaveTemplateDialog"
import { emptyMessage, messageComplete, templateInput, templateMessage, templateNameError, type BroadcastMessage } from "@/components/notifications/broadcast/broadcastMessage"
import { useMayOpen } from "@/components/shell/useMayOpen"
import { customTemplateHref, type TemplateChannel } from "./customTemplates"

// The templates page a custom template is opened from.
const pages: Record<TemplateChannel, { href: string; title: string }> = {
  email: { href: "/notifications/templates/email", title: "admin.notif.list.title" },
  in_app: { href: "/notifications/templates/in-app", title: "admin.notif.inapp.list.title" },
}

// Where someone without the templates page goes back to: they came from the broadcasts.
const broadcasts = { href: "/notifications/broadcasts", title: "ui.notif.broadcast.title" }

// A template just created here: its editor address opens with it at once, without a loader.
const justSaved = new Map<string, BroadcastTemplate>()

// One custom template (a saved broadcast message, not bound to any platform action): a name and the very fields of
// the broadcast composer, with the channels of a broadcast and no action or trigger settings. An empty id is a new
// template; `channel` is the templates page it belongs to (a new template starts on it).
export function CustomTemplateEditor({ id, channel }: { id: string; channel: TemplateChannel }) {
  const t = useT()
  const [loaded, setLoaded] = useState<{ id: string; template: BroadcastTemplate } | null>(() => {
    const seeded = id ? justSaved.get(id) : undefined
    return seeded ? { id, template: seeded } : null
  })
  const [error, setError] = useState<{ id: string; cause: unknown } | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (!id) return
    let cancelled = false
    getBroadcastTemplate(id).then(
      (template) => { if (!cancelled) { setLoaded({ id, template }); setError(null) } },
      (cause) => { if (!cancelled) setError({ id, cause }) },
    )
    return () => { cancelled = true }
  }, [id, reload])

  if (id && error?.id === id) return <LoadError message={t("admin.notif.customTpl.loadOneError")} error={error.cause} className="h-full" onRetry={() => { setError(null); setReload((n) => n + 1) }} />
  if (id && loaded?.id !== id) return <LoadingArea className="h-full" label={t("admin.loading")} />
  return <TemplateForm key={id || "new"} channel={channel} initial={id ? loaded!.template : null} />
}

function TemplateForm({ channel, initial }: { channel: TemplateChannel; initial: BroadcastTemplate | null }) {
  const t = useT()
  const router = useRouter()
  const mayOpen = useMayOpen()
  const page = mayOpen(pages[channel].href) ? pages[channel] : broadcasts
  const [saved, setSaved] = useState(initial)
  const fresh = (): BroadcastMessage => ({ ...emptyMessage(), email: channel === "email", inApp: channel === "in_app" })
  const [name, setName] = useState(initial?.Name ?? "")
  const [message, setMessage] = useState<BroadcastMessage>(() => initial ? templateMessage(initial) : fresh())
  const set = (patch: Partial<BroadcastMessage>) => setMessage((current) => ({ ...current, ...patch }))
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState("")
  const [serverName, setServerName] = useState<{ name: string; error: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState("")
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set())
  const touch = (field: string) => setTouched((current) => current.has(field) ? current : new Set(current).add(field))
  const clearField = (field: string) => setFieldErrors((current) => ({ ...current, [field]: "" }))
  const nameError = (touched.has("name") ? templateNameError(name) : "") || (serverName && serverName.name === name ? serverName.error : "")
  const reference = saved ? templateInput(saved.Name, templateMessage(saved)) : templateInput("", fresh())
  const dirty = JSON.stringify(templateInput(name, message)) !== JSON.stringify(reference)
  const title = saved ? saved.Name : t("admin.notif.customTpl.newTitle")

  async function save() {
    setFormError("")
    if (templateNameError(name) || !messageComplete(message)) {
      for (const field of ["name", "channels", "subject", "body", "title", "inAppBody"]) touch(field)
      return
    }
    if (saving) return
    setSaving(true)
    try {
      const input = templateInput(name, message)
      const result = saved ? await updateBroadcastTemplate(saved.ID, input) : await createBroadcastTemplate(input)
      toast.success(t("admin.notif.customTpl.saved"))
      setSaved(result)
      setName(result.Name)
      if (!saved) { justSaved.set(result.ID, result); router.replace(customTemplateHref(channel, result.ID)) }
    } catch (cause) {
      const errors = templateSaveError(cause)
      if (errors.name) setServerName({ name, error: errors.name })
      setFormError(errors.form ?? "")
    } finally { setSaving(false) }
  }

  async function remove() {
    if (!saved || deleting) return
    setDeleting(true)
    setDeleteError("")
    try {
      await deleteBroadcastTemplate(saved.ID)
      justSaved.delete(saved.ID)
      toast.success(t("admin.notif.customTpl.deleted"))
      setConfirmDelete(false)
      router.push(page.href)
    } catch (cause) {
      setDeleteError(localizedError(cause))
    } finally { setDeleting(false) }
  }

  return (
    <TemplateFrame
      header={<PageHeader onTitleLine="always" title={title} help={t("admin.notif.customTpl.editorIntro")} badge={<Badge tone="ok" size="sm">{t("admin.notif.customTpl.kind.custom")}</Badge>}
        crumbs={[{ label: t(page.title), href: page.href }, { label: title }]}
        actions={<>
          <PageMenu items={[saved !== null && { label: t("admin.notif.customTpl.delete"), icon: Trash2, danger: true, onSelect: () => { setDeleteError(""); setConfirmDelete(true) } }]} />
          <Button busy={saving} busyLabel={t("busy.saving")} disabled={!dirty} onClick={() => void save()}>{t("admin.notif.customTpl.save")}</Button>
        </>} />}
      form={<div className="space-y-6">
        {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
        <TemplateNameField id="custom-template-name" value={name} onChange={setName} onBlur={() => touch("name")} error={nameError} />
        <BroadcastMessageFields value={message} onChange={set} state={{ fieldErrors, clearField, touch, touched: (field) => touched.has(field) }} />
      </div>}
      preview={<BroadcastMessagePreview value={message} />}>
      <ConfirmDialog open={confirmDelete} onCancel={() => setConfirmDelete(false)} tone="danger"
        title={t("admin.notif.customTpl.deleteTitle")} description={t("admin.notif.customTpl.deleteBody", { name: saved?.Name ?? "" })}
        confirmLabel={t("admin.notif.customTpl.deleteAction")} busy={deleting} busyLabel={t("busy.deleting")} error={deleteError} onConfirm={() => void remove()} />
    </TemplateFrame>
  )
}

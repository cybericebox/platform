"use client"

import { useLang, useT } from "@/i18n/useT"
import { createContext, useContext, useRef, useState } from "react"
import { Download } from "lucide-react"
import { apiGetBlob } from "@/api/client"
import { downloadBlob } from "@/lib/downloadBlob"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import { formatBytes } from "@/lib/formatBytes"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/utils/cn"

/** Whether the person may download the files of the module on screen; without it a file is only named. */
export const FileDownloadsContext = createContext(true)

/** Downloads an attachment under its name in the task (cookie-auth blob); busy and error for the caller to show. */
export function useAttachmentDownload(file: { FileID: string; Name: string }) {
  useLang()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = useRef(false)
  async function download() {
    if (pending.current) return
    pending.current = true; setBusy(true); setError(null)
    try {
      const result = await apiGetBlob(`/api/exercises/files/${encodeURIComponent(file.FileID)}`)
      // No answer of success: the browser shows the file it saves.
      downloadBlob(result.blob, file.Name)
    } catch (cause) { setError(exerciseErrorMessage(cause)) }
    finally { pending.current = false; setBusy(false) }
  }
  return { download, busy, error }
}

/** A single filename block; the download route is never a visible link target. */
export function AttachmentDownload({ file, size, className }: { file: { FileID: string; Name: string }; size?: number; className?: string }) {
  const t = useT()
  const { download, busy, error } = useAttachmentDownload(file)
  const bytes = size ?? (file as { Size?: number }).Size
  const allowed = useContext(FileDownloadsContext)
  if (!allowed) return <p className={cn("min-w-0 flex-1 truncate py-2 text-sm", className)}>{file.Name}</p>
  return <div className={cn("min-w-0 flex-1", className)}>
    <HoverTooltip text={t("admin.exFiles.download")} className="flex w-fit max-w-full"><button type="button" onClick={() => void download()} disabled={busy} aria-busy={busy || undefined}
      aria-label={t(busy ? "admin.exFiles.downloading" : "admin.exTest.downloadFile", { name: file.Name })}
      className="group flex min-h-8 min-w-0 max-w-full items-center gap-2 rounded-md border border-border dark:border-[var(--ib-control)] px-3 py-1 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait">
      <span className="min-w-0 truncate">{file.Name}</span>
      {/* right after the name, seen while the file is under the pointer */}
      {busy ? <span className="inline-flex shrink-0 items-center gap-2 text-xs text-muted-foreground">{t("admin.exFiles.downloadingShort")}<Spinner size="sm" /></span> : <Download aria-hidden="true" className="row-reveal h-4 w-4 shrink-0 text-primary" />}
      {bytes !== undefined && !busy && <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(Math.max(bytes, 1024))}</span>}
    </button></HoverTooltip>
    {error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
  </div>
}

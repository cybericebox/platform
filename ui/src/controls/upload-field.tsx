"use client"

import { useId, useRef, useState, type DragEvent, type ReactNode } from "react"
import { Trash2 } from "lucide-react"
import { useT } from "@host/i18n/useT"
import { HoverTooltip } from "./hover-tooltip"

// What the preview may show: a local blob, an https address or one of this site. Anything else is not drawn.
function previewAddress(src: string | undefined): string | undefined {
  if (!src) return undefined
  try {
    const here = typeof window === "undefined" ? "https://site.invalid" : window.location.origin
    const url = new URL(src, here)
    return url.protocol === "blob:" || url.protocol === "https:" || url.origin === here ? url.href : undefined
  } catch {
    return undefined
  }
}

/**
 * The one image upload field: a label like any other field and under it one frame that is itself the button (a file
 * may also be dropped on it). Every state has the same height; the only other control is the small «remove» in the
 * corner. The page validates and uploads; this draws what it is told.
 */
export function UploadField({ id, title, help, aside, prompt, chosen, format, shape, src, accept, disabled, busy, progress, busyMark, error, onSelect, onRemove }: {
  id: string
  title: string
  /** The «?» beside the label: where the picture is seen. */
  help?: ReactNode
  /** What stands at the right end of the label line (a link to a template). */
  aside?: ReactNode
  /** The words of the empty field, for a file that is not a picture. */
  prompt?: string
  /** The name of the file taken, for a file with no picture to show. */
  chosen?: string | null
  /** Which file fits, in one short line inside the empty field. */
  format?: string
  /** "icon" shows the picture at its true 32px; "wide" is the taller field over the whole width. */
  shape: "icon" | "logo" | "wide"
  src?: string
  accept: string
  disabled?: boolean
  busy?: boolean
  /** Percent of the upload; none while the file is being prepared. */
  progress?: number | null
  /** The site's small loader, shown in the field while busy. */
  busyMark?: ReactNode
  error?: string
  onSelect: (file: File) => void
  onRemove?: () => void
}) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const labelID = useId()
  const textID = useId()
  const errorID = useId()
  const locked = disabled || busy
  const picture = previewAddress(src)
  function drag(event: DragEvent, inside: boolean) {
    event.preventDefault()
    // Leaving a child is not leaving the field.
    if (!inside && event.currentTarget.contains(event.relatedTarget as Node | null)) return
    setOver(inside && !locked)
  }
  function drop(event: DragEvent) {
    event.preventDefault()
    setOver(false)
    const file = event.dataTransfer.files?.[0]
    if (file && !locked) onSelect(file)
  }
  const uploading = progress === null || progress === undefined ? t("ui.upload.uploading") : t("ui.upload.uploadingPercent", { percent: progress })
  const state = busy ? "busy" : over ? "over" : picture ? "done" : "empty"
  return (
    <div className={`ib-upload ib-upload--${shape}${error ? " is-error" : ""}`} data-state={state}>
      <div className="ib-upload__head"><label id={labelID} htmlFor={id}>{title}</label>{help}{aside && <span style={{ marginInlineStart: "auto" }}>{aside}</span>}</div>
      <div className="ib-upload__box" onDragEnter={(event) => drag(event, true)} onDragOver={(event) => drag(event, true)} onDragLeave={(event) => drag(event, false)} onDrop={drop}>
        <button type="button" id={id} className="ib-upload__field" disabled={locked} data-busy={busy || undefined}
          aria-labelledby={`${labelID} ${textID}`} aria-describedby={error ? errorID : undefined} onClick={() => input.current?.click()}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a local blob or the media proxy, shown as it is */}
          {picture && (state === "done" || state === "over") ? <img className="ib-upload__picture" src={picture} alt="" /> : null}
          {state === "busy"
            ? <span id={textID} className="ib-upload__text">{busyMark}<span>{uploading}</span></span>
            : picture
              ? <span id={textID} className="ib-upload__over">{over ? t("ui.upload.release") : t("ui.upload.replace")}</span>
              : <span id={textID} className="ib-upload__text">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg>
                  <span>{over ? t("ui.upload.release") : chosen || (prompt ?? t("ui.upload.drop"))}</span>
                  {format && <small>{format}</small>}
                </span>}
        </button>
        {src && onRemove && !busy && (
          <HoverTooltip text={t("ui.upload.remove")} className="ib-upload__corner">
            <button type="button" className="ib-icon-btn ib-icon-btn--sm ib-btn--danger-icon ib-upload__remove" disabled={disabled} aria-label={t("ui.upload.removeNamed", { name: title })} onClick={onRemove}>
              <Trash2 aria-hidden="true" />
            </button>
          </HoverTooltip>
        )}
      </div>
      {error && <p id={errorID} className="ib-upload__error" role="alert">{error}</p>}
      <input ref={input} id={`${id}-file`} type="file" hidden accept={accept} disabled={locked}
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) onSelect(file) }} />
    </div>
  )
}

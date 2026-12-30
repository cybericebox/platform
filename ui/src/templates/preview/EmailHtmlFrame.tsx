"use client"

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { Expand, Monitor, Smartphone, Tablet, X } from "lucide-react"
import { useT } from "@host/i18n/useT"
import { Button } from "@host/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@ui/controls/dialog"
import { HoverTooltip } from "@ui/controls/hover-tooltip"

const VIEWPORTS = [
  { key: "desktop", width: 1024, icon: Monitor },
  { key: "tablet", width: 768, icon: Tablet },
  { key: "mobile", width: 390, icon: Smartphone },
] as const

/** The HTML the backend rendered, as a whole document. Images are inline, so it needs no base URL. */
function plainDocument(html: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>${html}</body></html>`
}

function subscribeViewport(onChange: () => void) {
  window.addEventListener("resize", onChange)
  return () => window.removeEventListener("resize", onChange)
}
const narrowViewport = () => window.innerWidth <= 680

/** A fixed responsive document viewport, scaled to fit its own visible container. */
function Viewport({ srcDoc, width, className, children }: { srcDoc?: string; width: number; className: string; children?: ReactNode }) {
  const t = useT()
  const shellRef = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState({ width: 0, height: 0 })
  const scale = available.width > 0 ? Math.min(1, available.width / width) : 1

  useEffect(() => {
    const shell = shellRef.current
    if (!shell) return
    const update = (next: { width: number; height: number }) => setAvailable((previous) => (previous.width === next.width && previous.height === next.height ? previous : { width: next.width, height: next.height }))
    update(shell.getBoundingClientRect())
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver((entries) => update(entries?.[0]?.contentRect ?? shell.getBoundingClientRect()))
    observer.observe(shell)
    return () => observer.disconnect()
  }, [])

  return <div ref={shellRef} className={`relative w-full overflow-hidden bg-(--ib-soft) ${className}`}>
    {srcDoc === undefined ? <div className="flex h-full items-center justify-center">{children}</div> : <div className="relative mx-auto h-full" style={{ width: width * scale }}>
      <iframe title={t("ui.tpl.preview.frame")} sandbox="" scrolling="yes" tabIndex={0} srcDoc={srcDoc} width={width}
        className="absolute left-0 top-0 max-w-none border-0 bg-white"
        style={{ width, height: available.height > 0 ? available.height / scale : "100%", transform: `scale(${scale})`, transformOrigin: "top left" }} />
    </div>}
  </div>
}

/**
 * The email in a fully isolated frame (sandbox="": no scripts, forms, popups or same-origin access; never add
 * allow-same-origin or allow-scripts), at the width of a computer, a tablet or a phone, with a larger view.
 */
export function EmailHtmlFrame({ html, fill, className = "h-[480px]", document = plainDocument, overlay, children }: {
  /** Undefined: `children` stands where the letter will be. */
  html?: string
  /** Takes the rest of the panel it stands in. */
  fill?: boolean
  className?: string
  /** How a site wraps the rendered letter into a document. */
  document?: (html: string) => string
  children?: ReactNode
  /** Drawn over the frame (the first loading). */
  overlay?: ReactNode
}) {
  const t = useT()
  const narrow = useSyncExternalStore(subscribeViewport, narrowViewport, () => false)
  const [selected, setSelected] = useState<(typeof VIEWPORTS)[number]["key"] | null>(null)
  const [expanded, setExpanded] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const device = selected ?? (narrow ? "mobile" : "desktop")
  const width = VIEWPORTS.find((preset) => preset.key === device)!.width
  const srcDoc = html === undefined ? undefined : document(html)

  return (
    <Dialog open={expanded} onOpenChange={setExpanded}>
      <div className={`min-w-0 w-full overflow-hidden ${fill ? "flex min-h-0 flex-1 flex-col" : ""}`}>
        <div role="group" aria-label={t("ui.tpl.preview.viewport")} className="@container flex shrink-0 flex-wrap items-center gap-1 border-b border-(--ib-line) bg-(--ib-surface) p-2">
          {VIEWPORTS.map(({ key, icon: Icon }) => (
            <HoverTooltip key={key} text={t(`ui.tpl.preview.${key}`)}>
              <Button type="button" size="icon" variant={device === key ? "secondary" : "ghost"} aria-pressed={device === key} aria-label={t(`ui.tpl.preview.${key}`)} onClick={() => setSelected(key)}>
                <Icon className="h-4 w-4" aria-hidden="true" />
              </Button>
            </HoverTooltip>
          ))}
          <span className="sr-only" role="status">{t("ui.tpl.preview.width", { width })}</span>
          <HoverTooltip text={t("ui.tpl.preview.expand")} className="ml-auto"><DialogTrigger asChild><Button type="button" variant="ghost" size="icon" aria-label={t("ui.tpl.preview.expand")} disabled={srcDoc === undefined}><Expand className="h-4 w-4" aria-hidden /></Button></DialogTrigger></HoverTooltip>
        </div>
        <div className={`relative ${fill ? "flex min-h-0 flex-1 flex-col" : ""}`}>
          <Viewport srcDoc={srcDoc} width={width} className={fill ? "min-h-0 flex-1" : className}>{children}</Viewport>
          {overlay && <div className="absolute inset-0 flex items-center justify-center">{overlay}</div>}
        </div>
        <DialogContent className="flex h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-6xl flex-col overflow-hidden" aria-describedby={undefined} onOpenAutoFocus={(event) => { event.preventDefault(); heading.current?.focus() }}>
          <div className="flex shrink-0 items-center justify-between gap-3">
            <DialogTitle ref={heading} tabIndex={-1} className="focus:outline-none">{t("ui.tpl.preview.expanded")}</DialogTitle>
            <HoverTooltip text={t("ui.tpl.preview.close")}><DialogClose asChild><Button type="button" variant="ghost" size="icon" aria-label={t("ui.tpl.preview.close")}><X className="h-4 w-4" aria-hidden /></Button></DialogClose></HoverTooltip>
          </div>
          <Viewport srcDoc={srcDoc} width={width} className="min-h-0 flex-1" />
        </DialogContent>
      </div>
    </Dialog>
  )
}

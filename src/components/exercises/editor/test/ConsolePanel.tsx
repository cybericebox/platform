"use client"

import { useT } from "@/i18n/useT"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import { ExternalLink, Monitor, Terminal, X } from "lucide-react"

import { ApiError } from "@/api/client"
import { openDeployLink } from "@/api/exercises/deploy"
import { Button } from "@/components/ui/button"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { isConsoleFrameUrl } from "@/lib/consoleFrame"
import { labDomainsOfPage } from "@/lib/labDomains"
import { newGrantTabName, submitGrant } from "@/lib/submitGrant"

/** The console page of a lab device did not show within this long: the frame is treated as blocked. */
export const CONSOLE_FRAME_TIMEOUT_MS = 15000
/** The device has no console in this lab: the lab has no web address to name its base domain (33518) or no such device. */
const NO_CONSOLE_CODE = 33518

type LinkState =
  | { kind: "loading" }
  | { kind: "ready"; url: string; grant: string }
  /** The laboratory answered with a link that is not the console origin: never framed. */
  | { kind: "refused" }
  | { kind: "none" }
  | { kind: "failed"; cause: unknown }

/** The console access of one device: the /_auth endpoint of the page the lab serves under its own domain, and a short-lived grant for it. */
function useConsoleLink(deployId: string, device: string, access: "terminal" | "vnc", allowed: boolean, attempt: number): LinkState {
  // The answer belongs to the request that asked: another device or attempt reads as loading until its own answer arrives.
  const requestId = `${deployId}|${device}|${access}|${attempt}`
  const [result, setResult] = useState<{ requestId: string; state: LinkState } | null>(null)
  useEffect(() => {
    if (!allowed) return
    let cancelled = false
    // The port is ignored for the console.
    openDeployLink(deployId, device, 0, access).then(
      (link) => { if (!cancelled) setResult({ requestId, state: isConsoleFrameUrl(link.URL, undefined, labDomainsOfPage()) ? { kind: "ready", url: link.URL, grant: link.Grant } : { kind: "refused" } }) },
      (cause) => {
        if (cancelled) return
        const missing = cause instanceof ApiError && (cause.status === 404 || cause.code === NO_CONSOLE_CODE)
        setResult({ requestId, state: missing ? { kind: "none" } : { kind: "failed", cause } })
      },
    )
    return () => { cancelled = true }
  }, [deployId, device, access, allowed, requestId])
  if (!allowed) return { kind: "none" }
  return result?.requestId === requestId ? result.state : { kind: "loading" }
}

/** The frame still shows its own empty page (before the grant form navigated it); a lab page of another origin cannot be read, so it throws. */
function isEmptyFrame(frame: HTMLIFrameElement): boolean {
  try { return frame.contentWindow?.location.href === "about:blank" } catch { return false }
}

/** An absolute https address. */
export function isHttpsUrl(link: string): boolean {
  try { return new URL(link).protocol === "https:" } catch { return false }
}

/** Opens the console in a tab of its own. The tab is opened inside the click, so the browser lets it through. */
export function useOpenConsoleTab(deployId: string, access: "terminal" | "vnc" = "terminal") {
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const open = useCallback((device: string) => {
    const tabName = newGrantTabName()
    const tab = window.open("about:blank", tabName)
    if (!tab) { setError(new Error("popup")); return }
    tab.opener = null
    setBusy(true)
    setError(null)
    openDeployLink(deployId, device, 0, access).then(
      (link) => {
        // Only an https /_auth endpoint is ever posted to: anything else (javascript:, data:, http:, another path) is refused
        // and the blank tab closed. The grant goes in a form body into the named tab, never in a URL.
        if (!isHttpsUrl(link.URL)) { tab.close(); setError(new Error("link")); return }
        try { submitGrant(tabName, { url: link.URL, grant: link.Grant }, "/") } catch { tab.close(); setError(new Error("link")) }
      },
      (cause) => { tab.close(); setError(cause) },
    ).finally(() => setBusy(false))
  }, [deployId, access])
  return { open, busy, error, clear: () => setError(null) }
}

/**
 * The console of a device inside the page: a frame with a header (device name, “Open in a new tab”, close). The
 * console page itself, its terminal and its file upload and download, belong to the laboratory; here it is only embedded.
 * It loads only when the laboratory allows this site as an ancestor of the frame and both share the registrable domain;
 * when it cannot (blocked, no console in the lab, the link refused) the panel says so with a way to the new tab, never a
 * blank frame.
 */
export function ConsolePanel({ deployId, device, access = "terminal", allowed, reason, onClose, className }: {
  deployId: string
  device: string
  /** The browser terminal of a device, or the screen of a virtual machine. */
  access?: "terminal" | "vnc"
  /** The laboratories can run a console at all (the capabilities); false: no link is asked for. */
  allowed: boolean
  /** Why not, when `allowed` is false. */
  reason: string
  onClose: () => void
  className?: string
}) {
  const t = useT()
  const [attempt, setAttempt] = useState(0)
  const link = useConsoleLink(deployId, device, access, allowed, attempt)
  const tab = useOpenConsoleTab(deployId, access)
  // The same panel says «screen» for a virtual machine.
  const text = (key: string, vars?: Record<string, string>) => t(`ed.d.${access === "vnc" ? "screen" : "console"}.${key}`, vars)
  const Icon = access === "vnc" ? Monitor : Terminal
  const url = link.kind === "ready" ? link.url : null
  const grant = link.kind === "ready" ? link.grant : null
  const frameName = `cib-console-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  // The grant is posted into the named frame once it is in the page; loads before that are the empty frame's own.
  const posted = useRef<string | null>(null)
  // What happened to the frame of this address: it loaded, or nothing came within the time.
  const [frame, setFrame] = useState<{ url: string | null; loaded: boolean; timedOut: boolean }>({ url: null, loaded: false, timedOut: false })
  const loaded = frame.url === url && frame.loaded
  const timedOut = frame.url === url && frame.timedOut
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!url || !grant) return
    posted.current = null
    // A refused endpoint posts nothing; the frame then never loads and the timeout below shows the error state.
    try { submitGrant(frameName, { url, grant }, "/"); posted.current = url } catch { /* shown by the load timeout */ }
  }, [url, grant, frameName])

  useEffect(() => {
    if (!url) return
    const timer = setTimeout(() => setFrame((current) => current.url === url && current.loaded ? current : { url, loaded: false, timedOut: true }), CONSOLE_FRAME_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [url])

  const retry = () => setAttempt((n) => n + 1)
  const newTab = <Button type="button" variant="outline" busy={tab.busy} busyLabel={text("opening")} onClick={() => tab.open(device)}>
    <ExternalLink aria-hidden="true" size={16} className="mr-1.5" />{text("newTab")}
  </Button>
  const failedFrame = link.kind === "ready" && timedOut && !loaded

  let body: React.ReactNode
  if (link.kind === "loading") body = <LoadingArea className="h-full" label={text("loading")} message={text("loading")} />
  else if (link.kind === "none") body = <LoadError className="h-full" message={text("none", { device })} help={reason || text("noneHelp")} />
  else if (link.kind === "refused") body = <LoadError className="h-full" message={text("refused", { device })} help={text("refusedHelp")} actions={newTab} />
  else if (link.kind === "failed") body = <LoadError className="h-full" message={text("failed", { device })} help={text("failedHelp")} error={link.cause} onRetry={retry} actions={newTab} />
  else body = <>
    {/* sandbox: scripts and the lab's own origin (its cookies) are needed by the console page; forms carry the file upload,
        downloads the file download. No top navigation, no popups, no modals. clipboard-*: copy and paste in the terminal.
        The grant is posted into this named frame by a form (never in the frame's address); the referrer carries this site's
        origin, which the lab checks against its list of allowed ancestors. */}
    {/* eslint-disable-next-line @eslint-react/dom-no-unsafe-iframe-sandbox -- the console page is served from the labs domain, a
        different origin from this site, so allow-same-origin only keeps its own cookies and storage; it cannot reach this page. */}
    <iframe title={text("frame", { device })} name={frameName} sandbox="allow-scripts allow-same-origin allow-forms allow-downloads"
      allow="clipboard-read; clipboard-write" referrerPolicy="origin" onLoad={(event) => { if (posted.current === url && !isEmptyFrame(event.currentTarget)) setFrame({ url, loaded: true, timedOut: false }) }}
      className={failedFrame ? "hidden" : "h-full w-full border-0 bg-background"} />
    {!loaded && !timedOut && <LoadingArea className="absolute inset-0 bg-background" label={text("loading")} message={text("loading")} />}
    {failedFrame && <LoadError className="h-full" message={text("blocked", { device })} help={text("blockedHelp")} onRetry={retry} actions={newTab} />}
  </>

  return <section aria-label={text("region", { device })} className={className ?? "flex min-w-0 flex-col overflow-hidden rounded-lg border border-border"}>
    <header className="flex items-center gap-2 border-b border-border px-3 py-2">
      <Icon aria-hidden="true" size={16} className="shrink-0 text-muted-foreground" />
      <h3 className="min-w-0 flex-1 truncate font-mono text-sm font-semibold text-foreground">{device}</h3>
      <HoverTooltip text={text("newTab")}>
        <span><Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={text("newTab")} disabled={tab.busy || !allowed} onClick={() => tab.open(device)}><ExternalLink aria-hidden="true" size={16} /></Button></span>
      </HoverTooltip>
      <HoverTooltip text={text("close")}>
        <Button ref={closeRef} type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={text("close")} onClick={onClose}><X aria-hidden="true" size={16} /></Button>
      </HoverTooltip>
    </header>
    <div className="relative h-[26rem] min-h-0 md:h-[32rem]">{body}</div>
    {/* A frame the laboratory refuses to be embedded in still "loads" (the browser shows its own error page inside), and a page
        of another origin cannot be inspected: so the way out is always at hand, not only when a failure is detected. */}
    {link.kind === "ready" && <p className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
      <span>{text("notShown")}</span>
      <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={tab.busy || !allowed} onClick={() => tab.open(device)}>{text("newTab")}</Button>
    </p>}
    {tab.error !== null && <p role="alert" className="border-t border-border px-3 py-2 text-xs text-destructive">
      {tab.error instanceof Error && tab.error.message === "popup" ? text("popup") : tab.error instanceof Error && tab.error.message === "link" ? text("refusedHelp") : text("failedHelp")}
    </p>}
  </section>
}

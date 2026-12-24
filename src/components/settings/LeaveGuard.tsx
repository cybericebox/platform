"use client"

import { useEffect, useState } from "react"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { useT } from "@/i18n/useT"

// Set while a confirmed link is followed: every mounted guard lets that one click through.
let leaving = false

/**
 * Asks before unsaved changes are lost: the browser's own prompt on reload or close, the dialog on a link inside the
 * panel. Several dirty cards mount several guards; the first one that handles a click wins.
 */
export function LeaveGuard({ dirty }: { dirty: boolean }) {
  const t = useT()
  const [target, setTarget] = useState<HTMLAnchorElement | null>(null)

  useEffect(() => {
    if (!dirty) return
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault() }
    const click = (event: MouseEvent) => {
      if (leaving || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null
      if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return
      // A link to the page itself (an anchor, the open tab) loses nothing.
      if (link.origin === window.location.origin && link.pathname === window.location.pathname) return
      event.preventDefault()
      event.stopPropagation()
      setTarget(link)
    }
    window.addEventListener("beforeunload", unload)
    document.addEventListener("click", click, true)
    return () => {
      window.removeEventListener("beforeunload", unload)
      document.removeEventListener("click", click, true)
    }
  }, [dirty])

  function leave() {
    const link = target
    setTarget(null)
    if (!link) return
    leaving = true
    // The link itself navigates, so the router treats it as before; one that left the page is followed by address.
    if (link.isConnected) link.click()
    else window.location.assign(link.href)
    leaving = false
  }

  return <ConfirmDialog open={target !== null} tone="danger" title={t("admin.settings.leave.title")} description={t("admin.settings.leave.body")}
    confirmLabel={t("admin.settings.leave.confirm")} onCancel={() => setTarget(null)} onConfirm={leave} />
}

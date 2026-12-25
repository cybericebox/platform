import { readStoredReturnContext, safeReturnUrl } from "@/lib/returnContext"
import { backHosts, classifyBack } from "@/lib/backLink"
import { resolveIdBack } from "@/lib/useBackLink"
import { adminOrigin, apiOrigin, eventDomain, exercisesOrigin, idOrigin, mainHost } from "@/lib/origins"
import { STORAGE_BACK } from "@/lib/storageKeys"
import { stripQueryParams } from "@/lib/stripQueryParams"

const HOSTS = backHosts({ main: mainHost, eventDomain }, { admin: adminOrigin, exercises: exercisesOrigin, id: idOrigin, api: apiOrigin })

/**
 * Takes ?return_to= (older links: ?return=) out of the address after it is checked and kept for this tab. Call it right
 * after resolveReturnContext. When it cannot be kept (no functional consent, blocked storage) it stays in the address,
 * which is then the only thing that survives a reload.
 */
export function cleanReturnAddress(search: URLSearchParams): void {
  const raw = search.get("return_to") ?? search.get("return")
  if (raw === null) return
  let storage: Storage | null = null
  try { storage = window.sessionStorage } catch { /* Blocked storage. */ }
  // The way back of the side menu, which may mount only later (the phone menu).
  resolveIdBack(raw, document.referrer, window.location.hostname, storage)
  const context = safeReturnUrl(raw)
  const link = classifyBack(raw, HOSTS)
  try {
    if (context && readStoredReturnContext().returnUrl !== context) return
    if (link && storage?.getItem(STORAGE_BACK) !== link.href) return
  } catch {
    return
  }
  stripQueryParams(["return_to", "return"])
}

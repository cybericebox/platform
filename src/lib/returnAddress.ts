import { useEffect } from "react"
import { safeReturnTo } from "@/lib/auth"
import { STORAGE_BACK } from "@/lib/storageKeys"
import { resolveIdBack } from "@/lib/useBackLink"
import { stripQueryParams } from "@/lib/stripQueryParams"
import { functionalAllowed } from "@/lib/consent"

/**
 * The profile's ?return_to= leaves the address once its way back is kept for this tab (useBackLink reads it from there
 * after that). It stays when it cannot be kept: no functional consent, blocked storage, or a target that is not a back
 * link. The sign-in pages do not use this: the server and the sign-in steps read their return_to from the address.
 */
export function cleanReturnAddress(param: string): void {
  let storage: Storage | null = null
  try { storage = functionalAllowed() ? window.sessionStorage : null } catch { /* Blocked storage. */ }
  const link = resolveIdBack(param, document.referrer, window.location.hostname, storage)
  try {
    const kept = link !== null && storage?.getItem(STORAGE_BACK) === link.href
    // A foreign or broken value is of no use to anyone.
    if (kept || !safeReturnTo(param, "")) stripQueryParams(["return_to"])
  } catch { /* Storage refused the read: the address keeps it. */ }
}

export function useCleanReturnAddress(param: string | null): void {
  useEffect(() => {
    if (param !== null) cleanReturnAddress(param)
  }, [param])
}

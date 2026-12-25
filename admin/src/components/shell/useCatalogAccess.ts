import { useEffect, useState } from "react"

import { apiGet } from "@/api/client"
import { catalogAllowed } from "@/components/user-menus/accountLinks"

/** The catalog's own rule (GET /exercises/access): the right to read it, staff of an event, or a module held. Asked again for
 *  another account or other rights; the answer is kept with the one it is about. */
export function useCatalogAccess(identity: string | undefined): boolean {
  const [answer, setAnswer] = useState<{ identity: string | undefined; allowed: boolean } | null>(null)
  useEffect(() => {
    let cancelled = false
    apiGet<Parameters<typeof catalogAllowed>[0]>("/api/exercises/access", undefined, { required: false })
      .then((access) => { if (!cancelled) setAnswer({ identity, allowed: catalogAllowed(access) }) })
      .catch(() => { if (!cancelled) setAnswer(null) })
    return () => { cancelled = true }
  }, [identity])
  return answer !== null && answer.identity === identity && answer.allowed
}

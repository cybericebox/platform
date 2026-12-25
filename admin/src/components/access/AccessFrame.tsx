"use client"
import { useT } from "@/i18n/useT"
import { type ReactNode } from "react"
import { NoAccess } from "@/components/rbac/NoAccess"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { useAccess } from "@/lib/access"

/** Waits for the rights of the person, then shows the page to who holds one of `any`. */
export function AccessGate({ any, children }: { any: readonly string[]; children: ReactNode }) {
  const t = useT()
  const { status, has, reload } = useAccess()
  if (status === "loading") return <LoadingArea className="h-full" label={t("admin.loading")} />
  if (status === "error") return <LoadError className="h-full" message={t("admin.access.loadError")} onRetry={reload} />
  if (status === "old" || !any.some(has)) return <NoAccess />
  return <>{children}</>
}

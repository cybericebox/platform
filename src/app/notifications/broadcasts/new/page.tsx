"use client"
import { Suspense } from "react"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { NoAccess } from "@/components/rbac/NoAccess"
import { BroadcastCompose } from "@/components/notifications/broadcast/BroadcastCompose"
import { BroadcastsList } from "@/components/notifications/broadcast/BroadcastsList"

export default function Page() {
  return (
    <RequirePermission perm="notifications.broadcast" fallback={<NoAccess />}>
      {/* The wizard opens over the list of broadcasts. */}
      <Suspense><BroadcastsList /></Suspense>
      <BroadcastCompose />
    </RequirePermission>
  )
}

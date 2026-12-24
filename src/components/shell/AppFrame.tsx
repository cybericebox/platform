"use client"
// The session, the rights and the shell around a page: the root layout and the global error screen share it.
import { IdentityConfirmDialog } from "@/components/auth/IdentityConfirmDialog"
import { SecondFactorNeededDialog } from "@/components/auth/SecondFactorNeededDialog"
import { ToastProvider } from "@/components/ui/toast"
import { AccessProvider } from "@/lib/access"
import { RoleProvider } from "@/lib/useRole"
import { AdminShell } from "./AdminShell"

export function AppFrame({ children, failure }: { children?: React.ReactNode; failure?: React.ReactNode }) {
  return (
    <RoleProvider>
      <AccessProvider>
        <ToastProvider><AdminShell failure={failure}>{children}</AdminShell></ToastProvider>
        <IdentityConfirmDialog />
        <SecondFactorNeededDialog />
      </AccessProvider>
    </RoleProvider>
  )
}

"use client"

import { usePathname } from "next/navigation"
import { AuthLayout, FramedAuthLayout } from "./AuthLayout"
import type { AuthVariant } from "./AuthSidePanel"

// The panel of each address: the same values the screen gives its own AuthLayout.
function panelOf(pathname: string): { variant: AuthVariant; reversed: boolean } {
  if (pathname.includes("/sign-up")) return { variant: "signup", reversed: true }
  if (pathname.includes("/forgot-password")) return { variant: "recover", reversed: true }
  return { variant: "signin", reversed: false }
}

/** The layout that stays while the person moves between the entry pages; the screens' own AuthLayout then adds nothing. */
export function AuthFrame({ children }: { children: React.ReactNode }) {
  const panel = panelOf(usePathname() || "/")
  return (
    <AuthLayout {...panel}>
      <FramedAuthLayout>{children}</FramedAuthLayout>
    </AuthLayout>
  )
}

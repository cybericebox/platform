"use client"

import * as React from "react"
import { AuthSidePanel, type AuthVariant } from "./AuthSidePanel"
import { cn } from "@/utils/cn"
import { PageFooter } from "@/components/PageFooter"
import { Wordmark } from "@/components/brand/Wordmark"
import { PageOutline } from "@ui/page-outline/PageOutline"

const Framed = React.createContext(false)

/** Marks what is already inside the shared layout (AuthFrame). */
export function FramedAuthLayout({ children }: { children: React.ReactNode }) {
  return <Framed value>{children}</Framed>
}

// Split auth layout (ds-v2 auth-split): brand-mass panel + form on paper.
// Panel side alternates per page as before: `reversed` puts the panel on the
// LEFT (sign-up, recover, setup); otherwise it sits on the right (sign-in, reset).
// `variant` selects the per-page copy shown on the panel.
export function AuthLayout({
  children,
  reversed = false,
  variant = "signin",
}: {
  children: React.ReactNode
  reversed?: boolean
  variant?: AuthVariant
}) {
  if (React.useContext(Framed)) return <>{children}</>
  return (
    <div
      className={cn(
        // form column ≈58%, brand panel ≈42%; flex-1 of the body (min-h-dvh), so a site banner above does not add a page scroll
        "grid flex-1",
        reversed
          ? "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
          : "lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]"
      )}
    >
      {/* DOM order is the reading and tab order: the form column first, the decorative panel after it.
          lg:order-* only places them on the screen (the panel side alternates per page). */}
      <div
        className={cn(
          "flex min-w-0 flex-col",
          variant === "signin" && "relative isolate",
          reversed ? "lg:order-2" : "lg:order-1"
        )}
      >
        {/* narrow screens: the panel is hidden, so the lockup moves above the form */}
        <header className="px-6 pt-5 lg:hidden">
          <Wordmark size="md" />
        </header>
        <main id="main" tabIndex={-1} className="flex flex-1 items-center justify-center px-4 py-8 outline-none sm:px-6 sm:py-12 md:px-10">
          {children}
        </main>
        {/* narrow screens: theme switch at the bottom (on wide screens it sits in the panel footer) */}
        <PageFooter className="pt-0 lg:hidden" />
        {variant === "signin" && <PageOutline kind="keys" />}
      </div>
      <AuthSidePanel variant={variant} className={reversed ? "lg:order-1" : "lg:order-2"} />
    </div>
  )
}

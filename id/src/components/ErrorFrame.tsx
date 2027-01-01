"use client"

import type React from "react"
import { useEffect, useState } from "react"

import { apiGet } from "@/api/client"
import { PageFooter } from "@/components/PageFooter"
import { AccountMenu } from "@/components/profile/AccountMenu"
import { ProfileBar } from "@/components/profile/ProfileFrame"
import type { Account } from "@/components/profile/types"
import { InboxButton } from "@ui/user-menus/InboxButton"
import { cn } from "@/utils/cn"

/**
 * The frame of the route-level 404 and error pages: the bar of the profile. A signed-in person has the bell and the
 * account menu in it, as on the profile; a guest has the logo alone and the footer of ID's pages (language, cookies).
 */
export function ErrorFrame({ children }: { children: React.ReactNode }) {
  // undefined: not asked yet; null: a guest (or the account cannot be read)
  const [account, setAccount] = useState<Account | null | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    apiGet<Account>("/api/auth/account", undefined, { required: false })
      .then((data) => { if (!cancelled) setAccount(data) })
      .catch(() => { if (!cancelled) setAccount(null) })
    return () => { cancelled = true }
  }, [])

  return (
    // under 1024px the outline of the page would run under the links of a guest's footer
    <div className={cn("flex min-h-dvh flex-col", !account && "max-lg:[&_[data-page-outline]]:hidden")}>
      {/* until the answer the bar keeps the places of the bell and the avatar */}
      <ProfileBar>
        {account === undefined ? undefined : account === null ? <></> : (
          <>
            <InboxButton />
            <AccountMenu account={account} />
          </>
        )}
      </ProfileBar>
      {children}
      {/* a signed-in person has no footer, as on the profile; its place is kept from the start for a guest */}
      {!account && <PageFooter className={cn(account === undefined && "invisible")} />}
    </div>
  )
}

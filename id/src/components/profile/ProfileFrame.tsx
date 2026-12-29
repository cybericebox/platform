"use client"

// The frame of the profile: the bar and the page title's line stand from the first byte and stay put; only the content
// area waits. Nothing of the account is drawn before it is known: the bar keeps the places of the bell and the avatar.
import type React from "react"
import { Bell, User as UserIcon } from "lucide-react"
import { Wordmark } from "@/components/brand/Wordmark"
import { LoadingArea } from "@/components/ui/spinner"
import "@ui/user-menus/user-menus.css"

/** The bar of an event site: the whole window, opaque, stays at the top; its content is as wide as the page. */
export function ProfileBar({ children }: { children?: React.ReactNode }) {
  return (
    <header data-topbar className="sticky top-0 z-[var(--z-topbar)] shrink-0 border-b border-line bg-surface">
      <div className="mx-auto flex h-14 w-full max-w-4xl items-center justify-between gap-3 px-4 sm:px-6 md:h-15">
        <Wordmark size="bar" />
        <div className="flex items-center gap-3">
          {children ?? (
            // the two controls keep their own icons while their data is on the way; they do nothing yet
            <>
              <span aria-hidden="true" data-placeholder className="ib-head ib-head-btn ib-head-bell"><Bell size={18} strokeWidth={2} /></span>
              <span aria-hidden="true" data-placeholder className="ib-head ib-head-btn ib-head-avatar"><span><UserIcon size={16} /></span></span>
            </>
          )}
        </div>
      </div>
    </header>
  )
}

/** overflow-visible: the base style makes main a scroll box, which would stop the left column from sticking. */
export const PROFILE_MAIN_CLASS = "mx-auto w-full max-w-4xl overflow-visible px-4 pb-10 pt-6 outline-none sm:px-6"

/** `heading` stands where the loaded page has it; without one its line is only kept, so nothing moves later. */
export function ProfileFrame({ heading }: { heading?: React.ReactNode }) {
  return (
    <>
      <ProfileBar />
      <main id="main" tabIndex={-1} className={PROFILE_MAIN_CLASS}>
        <div className="md:flex md:items-start md:gap-6">
          <div className="mb-6 min-h-8 md:mb-0 md:w-56 md:shrink-0">{heading}</div>
          <div className="min-w-0 flex-1"><LoadingArea className="min-h-80" /></div>
        </div>
      </main>
    </>
  )
}

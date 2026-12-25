"use client"

import { useT } from "@/i18n/useT"
import type { ComponentPropsWithRef } from "react"
import { usePathname } from "next/navigation"
import { feedbackHref } from "@/utils/feedback"
import "./feedback-link.css"

// A plain <a href="mailto:…"> that sits in the site footer (or the /manage account menu): it is part of the
// server-rendered / static HTML, so it works without JavaScript. usePathname still renders on the static pass.
// `app` overrides the app name in the subject (event sites pass the event name); the rest of the props pass through,
// so a menu item can wrap it with `asChild` (className, ref, role, children).
export function FeedbackLink({ app, children, ...rest }: { app?: string } & Omit<ComponentPropsWithRef<"a">, "href">) {
  const t = useT()
  const pathname = usePathname() || "/"
  const subject = t("feedback.subject", { app: app ?? t("feedback.app"), page: pathname })
  return (
    <a {...rest} href={feedbackHref(subject)} suppressHydrationWarning>
      {children ?? t("feedback.link")}
    </a>
  )
}

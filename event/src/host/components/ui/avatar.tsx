"use client"

import { cn } from "@/utils/cn"
import { requireApiOrigin } from "@/utils/origins"

const letter = (value?: string) => [...(value?.trim() ?? "")][0] ?? ""

/** A person's picture, or their initials on the brand fill when there is none. Decorative: the name is shown beside it. */
export function Avatar({ picture, firstName, lastName, email, className }: { picture?: string; firstName?: string; lastName?: string; email?: string; className?: string }) {
  const initials = (letter(firstName) + letter(lastName) || letter(email) || "?").toLocaleUpperCase("uk-UA")
  return <span aria-hidden="true" className={cn("inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--ib-brand)] text-xs font-medium text-[var(--ib-on-brand)]", className)}>
    {picture
      // eslint-disable-next-line @next/next/no-img-element -- a small avatar of the platform
      ? <img src={picture.startsWith("/") ? `${requireApiOrigin()}${picture}` : picture} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
      : initials}
  </span>
}

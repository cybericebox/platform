"use client"

import { cn } from "@/utils/cn"

import { CREST_SRC } from "@/components/brand/Logo"
import "./spinner.css"
import { useT } from "@/i18n/useT"

const SIZE_CLASS = {
  sm: "crest-loader-sm",
  md: "crest-loader-md",
  lg: "crest-loader-lg",
} as const

// Small inline activity indicator. Page and area loaders can show progress text.
export function Spinner({
  size = "sm",
  label,
  className,
}: {
  size?: "sm" | "md" | "lg"
  label?: string
  className?: string
}) {
  const t = useT()
  return (
    <span
      role="status"
      aria-label={label ? undefined : t("common.loading")}
      className={cn("inline-flex items-center justify-center leading-none", className)}
    >
      <span
        aria-hidden="true"
        className={cn("crest-loader", SIZE_CLASS[size])}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={CREST_SRC} alt="" />
      </span>
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  )
}

// The crest inside a busy button: decorative, the button's busy label says what runs. Idle, the same picture waits in
// the hidden busy face (loaded before the button becomes busy, and then the same element is shown), without the pulse.
export function CrestMark({ idle }: { idle?: boolean }) {
  return (
    <span aria-hidden="true" className={idle ? "ib-btn__mark" : "crest-loader crest-loader-sm ib-btn__mark"}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={CREST_SRC} alt="" />
    </span>
  )
}

export function LoadingArea({ label, message, className }: { label?: string; message?: string; className?: string }) {
  const t = useT()
  return <div className={cn("loading-area", className)}><Spinner size="lg" label={label ?? message ?? t("common.loading")} />{message && <span className="loading-area-label" aria-hidden="true">{message}</span>}</div>
}

// Full-screen centered loader for page-level loading states.
export function PageLoader({ label, message }: { label?: string; message?: string }) {
  const t = useT()
  return (
    <div className="loading-area loading-area-page fixed inset-0 z-[var(--z-popover)] bg-(--ib-ground)">
      <Spinner size="lg" label={label ?? message ?? t("common.loading")} />
      {message && <span className="loading-area-label" aria-hidden="true">{message}</span>}
    </div>
  )
}

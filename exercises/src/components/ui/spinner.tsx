"use client"

import { useT } from "@/i18n/useT"
import { cn } from "@/utils/cn"
import { CREST_SRC } from "@/components/brand/Logo"
import "./spinner.css"

const SIZE_CLASS = {
  sm: "crest-loader-sm",
  md: "crest-loader-md",
  lg: "crest-loader-lg",
  auto: "crest-loader-auto",
} as const

// Small inline activity indicator. Block loaders can show explicit progress text.
export function Spinner({
  size = "sm",
  label,
  className,
}: {
  size?: "sm" | "md" | "lg" | "auto"
  label?: string
  className?: string
}) {
  const t = useT()
  return (
    <span
      role="status"
      aria-label={label ? undefined : t("admin.loading")}
      className={cn("inline-flex items-center justify-center leading-none", className)}
    >
      <span aria-hidden="true" className={cn("crest-loader", SIZE_CLASS[size])}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={CREST_SRC} alt="" />
      </span>
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  )
}

// Block-level loading state: the crest is centered in the area being loaded
// and scales with that area's inline size instead of inheriting a page-wide size.
// `note` is a second line that is always laid out (hidden until `noteShown`), so showing it never moves the block.
export function LoadingArea({ label, message, note, noteShown = true, compact = false, className }: { label?: string; message?: string; note?: string; noteShown?: boolean; compact?: boolean; className?: string }) {
  const t = useT()
  return <div className={cn("loading-area", compact ? "loading-area-compact" : "loading-area-panel", className)}><Spinner size="auto" label={label ?? message ?? t("admin.loading")} />{message && <span className="loading-area-label" aria-hidden="true">{message}</span>}{note && <span className={cn("loading-area-label max-w-[44ch]", !noteShown && "invisible")} aria-hidden="true">{note}</span>}</div>
}

// Full-screen centered loader for page-level loading states.
export function PageLoader({ label, message }: { label?: string; message?: string }) {
  const t = useT()
  return (
    <div className="loading-area loading-area-page fixed inset-0 z-(--ib-z-loader) bg-(--ib-ground)">
      <Spinner size="auto" label={label ?? message ?? t("admin.loading")} />
      {message && <span className="loading-area-label" aria-hidden="true">{message}</span>}
    </div>
  )
}

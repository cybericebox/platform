import { CREST_SRC } from "@/components/brand/Logo"
import { cn } from "@/utils/cn"
import "./spinner.css"

// The crest of a busy button: decorative, the busy label names the operation. Idle, the same picture waits in the
// hidden busy face, in a box of the same size: it is loaded before the button becomes busy (the same element is then
// shown, so there is never a gap), and the face is as wide as when it shows.
export function BusyMark({ idle }: { idle?: boolean }) {
  return <span aria-hidden="true" className={cn("ib-btn__mark", !idle && "crest-loader")}>
    {/* eslint-disable-next-line @next/next/no-img-element -- static export, unoptimized images */}
    <img src={CREST_SRC} alt="" />
  </span>
}

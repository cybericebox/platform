import type { ReactNode } from "react"
import { GuideShell } from "@/components/guide/GuideShell"

export default function Layout({ children }: { children: ReactNode }) {
  return <GuideShell>{children}</GuideShell>
}

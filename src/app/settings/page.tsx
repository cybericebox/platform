"use client"
import { useRouter } from "next/navigation"
import { useEffect } from "react"
import { LoadingArea } from "@/components/ui/spinner"
import { useT } from "@/i18n/useT"

/** "Settings" has no page of its own: old links and the menu land on the first tab. */
export default function Page() {
  const t = useT()
  const router = useRouter()
  useEffect(() => { router.replace("/settings/mail") }, [router])
  return <LoadingArea className="min-h-72" label={t("admin.loading")} />
}

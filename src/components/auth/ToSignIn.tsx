"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { LoadingArea } from "@/components/ui/spinner"
import { t } from "@/i18n/t"

/** An address that is gone leads to the sign-in page with its query (return_to, reauth). */
export function ToSignIn() {
  const router = useRouter()
  useEffect(() => { router.replace(`/sign-in/${window.location.search}`) }, [router])
  return <LoadingArea label={t("common.loading")} />
}

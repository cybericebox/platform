"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { LoadingArea } from "@/components/ui/spinner"

import { useT } from "@/i18n/useT"

/** An address that is gone leads to the sign-in page with its query (return_to, reauth). */
export function ToSignIn() {
  const t = useT()
  const router = useRouter()
  useEffect(() => { router.replace(`/sign-in/${window.location.search}`) }, [router])
  return <LoadingArea label={t("common.loading")} />
}

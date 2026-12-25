import type { Metadata } from "next"
import { ErrorPage } from "@/components/ErrorPage"
import { t } from "@/i18n/t"

export const metadata: Metadata = { title: t("exercises.meta.notFound") }

// Next answers with a real 404 for this file (static export: 404.html). It renders inside the root layout,
// so the shell is already there.
export default function NotFound() {
  return <ErrorPage mode="block" status={404} />
}

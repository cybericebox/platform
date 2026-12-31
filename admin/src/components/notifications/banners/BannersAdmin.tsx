"use client"

import { useT } from "@/i18n/useT"
import { ApiError } from "@/api/client"
import { createBanner, deleteBanner, listBanners, updateBanner } from "@/api/notifications/banners"
import { SiteBanner } from "@/components/shell/SiteBanner"
import { localizedError } from "@/i18n/apiError"
import { useRole } from "@/lib/useRole"
import { formatDateTime } from "@/lib/locale"
import { BannersPage } from "@ui/notifications/banners/BannersPage"
import type { BannerField, BannerSource } from "@ui/notifications/banners/model"
import { EventPicker } from "./EventPicker"

export { bannerState, bannersBySite } from "@ui/notifications/banners/BannersPage"

const BANNER_FIELDS: Record<string, BannerField> = {
  "Banner text is required": "text",
  "Banner link label is too long": "linkLabel",
  "Banner link must be an https address or a site path": "linkURL",
  "Banner end must be after its start": "to",
  "Select at least one banner target": "targetMode",
}
function errorField(error: unknown): BannerField | undefined {
  if (!(error instanceof ApiError) || error.code !== 20224) return undefined
  const body = error.body as { Status?: { Message?: string } } | null
  return BANNER_FIELDS[body?.Status?.Message ?? error.message]
}

/** “Site banners” of the platform: every site and chosen events. */
export function BannersAdmin() {
  const t = useT()
  const canWrite = useRole().can("notifications.banners.write")
  const source: BannerSource = {
    table: "admin.notif.banners",
    canWrite,
    date: formatDateTime,
    list: listBanners,
    create: createBanner,
    update: updateBanner,
    remove: deleteBanner,
    audiences: AUDIENCES,
    errorField,
    failure: localizedError,
    preview: (banner) => <SiteBanner className="border-b-0" banner={banner} />,
    eventPicker: (value, onChange) => <EventPicker value={value} onChange={onChange} />,
    texts: { title: t("ui.notif.banners.title"), scopeHint: t("ui.notif.banners.scopeHint"), deleteBody: t("ui.notif.banners.deleteBody") },
  }
  return <BannersPage source={source} />
}

const AUDIENCES: BannerSource["audiences"] = ["everyone", "signed_in"]

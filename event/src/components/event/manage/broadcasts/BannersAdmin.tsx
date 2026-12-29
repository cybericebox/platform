"use client"

import { createManageBanner, deleteManageBanner, getManageBanners, ManageBannerFieldError, updateManageBanner, type ManageBanner, type ManageBannerInput } from "@/api/manageBanners"
import { SiteBanner } from "@/components/event/SiteBanners"
import { failureText } from "@/components/ui/toastApiError"
import { useT } from "@/i18n/useT"
import { BannersPage } from "@ui/notifications/banners/BannersPage"
import type { BannerField, BannerInput, BannerSource } from "@ui/notifications/banners/model"
import { useManager } from "../ManagerShell"
import { PageAction, PageName } from "../PageLine"
import "./broadcasts.css"

const FIELDS: Record<ManageBannerFieldError["field"], BannerField> = { Text: "text", LinkLabel: "linkLabel", LinkURL: "linkURL", ActiveTo: "to" }

/** “Banners”: the banners of the event's site, on the platform panel's own page. Viewers only read. */
export function BannersAdmin() {
  const t = useT()
  const { event, canManage } = useManager()
  const eventID = event.EventID
  const source: BannerSource = {
    table: "event.banners",
    scope: eventID,
    canWrite: canManage,
    frame: "event-manage-settings event-table-bleed",
    lineAction: action => <><PageName>{t("ui.notif.banners.title")}</PageName>{action && <PageAction>{action}</PageAction>}</>,
    list: () => getManageBanners(eventID),
    create: (input: BannerInput) => createManageBanner(eventID, input as ManageBannerInput),
    update: (id, input) => updateManageBanner(eventID, id, input as ManageBannerInput),
    remove: (id) => deleteManageBanner(eventID, id),
    audiences: AUDIENCES,
    errorField: (error) => error instanceof ManageBannerFieldError ? FIELDS[error.field] : undefined,
    failure: (error) => failureText(error, t("manage.banners.error.save")),
    preview: (banner) => <SiteBanner banner={{ ...banner } as Parameters<typeof SiteBanner>[0]["banner"]} onDismiss={() => undefined} />,
    texts: { title: t("ui.notif.banners.title"), scopeHint: t("manage.banners.scopeHint"), deleteBody: t("manage.banners.deleteBody") },
  }
  return <BannersPage source={source} />
}

const AUDIENCES: BannerSource["audiences"] = ["everyone", "signed_in", "participants"]
export type { ManageBanner }

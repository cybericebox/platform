"use client"
import { useT } from "@/i18n/useT"
import { useCallback, useEffect, useState } from "react"
import { getImageRegistrySettings, type ImageRegistrySettings } from "@/api/imageRegistry/settings"
import { useRole } from "@/lib/useRole"
import { ImageRegistryCard } from "@/components/settings/ImageRegistryCard"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"

/** Loads the image registry settings and shows their card; loading and load errors fill the block. */
export function ImageRegistrySection() {
  const t = useT()
  const canWrite = useRole().can("platform.settings.write")
  const [settings, setSettings] = useState<ImageRegistrySettings | null>(null)
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null)

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      setSettings(await getImageRegistrySettings())
    } catch (cause) {
      setLoadError({ cause })
    }
  }, [])

  useEffect(() => { queueMicrotask(() => void load()) }, [load])

  if (!settings) return (
    <Card>
      <CardHeader><CardTitle className="text-base">{t("admin.imageRegistry.title")}</CardTitle></CardHeader>
      <CardContent className="flex min-h-48 flex-col">
        {loadError ? <LoadError message={t("admin.imageRegistry.loadError")} error={loadError.cause} onRetry={() => void load()} className="flex-1" />
          : <LoadingArea className="flex-1" label={t("admin.loading")} />}
      </CardContent>
    </Card>
  )
  return <ImageRegistryCard settings={settings} canWrite={canWrite} onChange={setSettings} />
}

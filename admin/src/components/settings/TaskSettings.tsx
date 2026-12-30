"use client"
import { useT } from "@/i18n/useT"
import { ImageRegistrySection } from "@/components/settings/ImageRegistrySection"
import { LimitSettingsCard } from "@/components/settings/LimitSettingsCard"
import { NodeProfilesCard } from "@/components/settings/NodeProfilesCard"
import type { Unit } from "@/lib/limitUnits"

const SIZE: Unit[] = ["MiB", "GiB"]
const TIME: Unit[] = ["hours", "days"]
const ARCHIVE_UNITS = { ArchiveBytes: SIZE, EntryBytes: SIZE, UnpackedBytes: SIZE, Entries: [] }
const TEST_RUN_UNITS = { Lease: TIME, LeaseMax: TIME }
const ARCHIVE_GROUPS = [{ keys: ["ArchiveBytes", "EntryBytes", "UnpackedBytes", "Entries"] }]
const TEST_RUN_GROUPS = [{ keys: ["Lease", "LeaseMax"] }]
const labelKey = (key: string) => `admin.limits.field.${key}`

/** What a task may take: the image registry, archive limits, test runs, node profiles. */
export function TaskSettings() {
  const t = useT()
  return (
    <>
        <ImageRegistrySection />
        <LimitSettingsCard card="archive-limits" title={t("admin.limits.card.archive.title")} description={t("admin.limits.card.archive.description")}
          groups={ARCHIVE_GROUPS} units={ARCHIVE_UNITS} labelKey={labelKey} />
        <LimitSettingsCard card="test-runs" title={t("admin.limits.card.testRuns.title")} description={t("admin.limits.card.testRuns.description")}
          groups={TEST_RUN_GROUPS} units={TEST_RUN_UNITS} labelKey={labelKey} />
        <NodeProfilesCard />
    </>
  )
}

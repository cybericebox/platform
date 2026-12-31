import { t } from "@/i18n/t"
import type { TestVariantOption } from "@/components/exercises/ExerciseHeader"

type VariantShape = { Topology: { Devices: readonly object[] } }

/**
 * Test-menu entries. A static variant (no devices) needs no laboratory, so the platform state never disables it;
 * a lab variant needs connected laboratories and allowed infrastructure.
 */
export function testVariantOptions(
  variants: readonly VariantShape[],
  /** profiles: what the clusters in use can run; a kind none runs disables the variant that needs it. */
  platform: { laboratories: boolean | null; infraAllowed: boolean; profiles?: { container: string; microvm: string; vm: string } },
  labelOf: (n: number) => string,
): TestVariantOption[] {
  const reason = !platform.infraAllowed ? t("exercises.infra.blocked")
    : platform.laboratories === false ? t("admin.exPage.action.testNoPlatform") : undefined
  // Still loading (null): a lab variant waits disabled, but claims nothing about the platform.
  const waiting = platform.laboratories === null
  return variants.map((variant, index) => {
    const lab = variant.Topology.Devices.length > 0
    const kindless = variant.Topology.Devices.some((device) => platform.profiles?.[((device as { Profile?: string }).Profile || "container") as "vm"] === "none")
    const why = reason ?? (kindless ? t("exercises.start.noMachineKind") : undefined)
    return { index, label: labelOf(index + 1), disabled: lab && (why !== undefined || waiting), ...(lab && why ? { reason: why } : {}) }
  })
}

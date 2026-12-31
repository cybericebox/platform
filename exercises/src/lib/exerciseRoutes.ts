/** /detail?id=…[&version=…] — the one exercise page for every state. */
export function exerciseHref(id: string, versionId?: string | null): string {
  const params = new URLSearchParams({ id })
  if (versionId) params.set("version", versionId)
  return `/detail?${params}`
}

/** The module page with the start dialog open: where a test refused for want of room goes back to. */
export function testRefusedHref(exerciseId: string, variantId: string): string {
  return `${exerciseHref(exerciseId)}&${new URLSearchParams({ test: variantId })}`
}

/** /test?exercise=…&deploy=… — the testing page of a running test deploy. */
export function testLabHref(exerciseId: string, deployId: string): string {
  return `/test?${new URLSearchParams({ exercise: exerciseId, deploy: deployId })}`
}

/** /test?exercise=…&version=…&variant=…[&minutes=…] — the testing page, which starts the deploy of that variant for the chosen run length. */
export function testLabStartHref(exerciseId: string, versionId: string, variantId: string, leaseMinutes?: number): string {
  const params = new URLSearchParams({ exercise: exerciseId, version: versionId, variant: variantId })
  if (leaseMinutes) params.set("minutes", String(leaseMinutes))
  return `/test?${params}`
}

/** The module as a participant reads it, without its laboratory: the answers can be tried. */
export function walkthroughHref(exerciseId: string, versionId: string, variantId: string): string {
  return `/test?${new URLSearchParams({ exercise: exerciseId, version: versionId, variant: variantId, nolab: "1" })}`
}

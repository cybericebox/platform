/**
 * access.ts — the caller's rights in the exercise catalog app.
 *
 * GET /api/exercises/access → {IsAdmin, CanCreateCatalog, CanPublish, CanDelete, CanExport, CanImport, Events}.
 * Events are the events where the caller is owner/manager/viewer; CanWrite = owner|manager.
 */
import { apiGet } from "@/api/client"

export type AccessEvent = {
  ID: string
  Name: string
  Tag: string
  CanWrite: boolean
  InfrastructureAllowed: boolean
}

export type ExerciseAccess = {
  IsAdmin: boolean
  CanCreateCatalog: boolean
  CanPublish: boolean
  CanDelete: boolean
  /** Export something: any task (exercises.export), or an event moderator's own event tasks (per task Permissions.CanExport). */
  CanExport: boolean
  /** Import somewhere: the catalog (CanCreateCatalog) or an event the user manages. */
  CanImport: boolean
  /** Holds a live grant on some catalog module, their own or through a group: enough to open the catalog. */
  HasModuleGrants: boolean
  Events: AccessEvent[]
}

type RawAccess = Partial<Omit<ExerciseAccess, "Events">> & { Events?: Partial<AccessEvent>[] | null }

export function normalizeAccess(raw: RawAccess | null | undefined): ExerciseAccess {
  return {
    IsAdmin: raw?.IsAdmin ?? false,
    CanCreateCatalog: raw?.CanCreateCatalog ?? false,
    CanPublish: raw?.CanPublish ?? false,
    CanDelete: raw?.CanDelete ?? false,
    CanExport: raw?.CanExport ?? false,
    // An older API has no CanImport: import was the catalog's, for exercises.write.
    CanImport: raw?.CanImport ?? raw?.CanCreateCatalog ?? false,
    HasModuleGrants: raw?.HasModuleGrants ?? false,
    Events: (raw?.Events ?? []).filter((event) => event.ID).map((event) => ({
      ID: event.ID ?? "",
      Name: event.Name ?? "",
      Tag: event.Tag ?? "",
      CanWrite: event.CanWrite ?? false,
      InfrastructureAllowed: event.InfrastructureAllowed ?? false,
    })),
  }
}

const FLAGS = ["IsAdmin", "CanCreateCatalog", "CanPublish", "CanDelete", "CanExport", "CanImport", "HasModuleGrants"] as const

/** Whether `next` lacks something `before` allowed. A new event, a new name or another order takes nothing away. */
export function losesAccess(before: ExerciseAccess, next: ExerciseAccess): boolean {
  if (FLAGS.some((flag) => before[flag] && !next[flag])) return true
  const events = new Map(next.Events.map((event) => [event.ID, event]))
  return before.Events.some((event) => {
    const now = events.get(event.ID)
    return !now || (event.CanWrite && !now.CanWrite) || (event.InfrastructureAllowed && !now.InfrastructureAllowed)
  })
}

/** GET /api/exercises/access; `eventId`: the event the person came from, listed when they may create modules there. */
export async function getExerciseAccess(eventId: string | null = null): Promise<ExerciseAccess> {
  return normalizeAccess(await apiGet<RawAccess | null>(eventId ? `/api/exercises/access?event=${encodeURIComponent(eventId)}` : "/api/exercises/access"))
}

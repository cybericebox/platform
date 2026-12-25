/**
 * catalogList.ts — catalog table rules: one status per row, the status filter,
 * the difficulty level and the server's list limits.
 */
import type { Exercise, ExerciseListItem, ExerciseStatus } from "@/api/exercises/catalog"

/** The single status shown in the table. */
export type CatalogStatus = "published" | "changed" | "draft" | "archived" | "none"

const FROM_SERVER: Record<ExerciseStatus, CatalogStatus> = {
  none: "none", draft_only: "draft", changed: "changed", published: "published", archived: "archived",
}

/** The server's Status; derived from the version flags for an older API. */
export function catalogStatus(item: Pick<ExerciseListItem, "ArchivedAt" | "HasDraft" | "HasPublished"> & { Status?: ExerciseStatus | null }): CatalogStatus {
  if (item.Status && item.Status in FROM_SERVER) return FROM_SERVER[item.Status]
  if (item.ArchivedAt) return "archived"
  if (item.HasPublished) return item.HasDraft ? "changed" : "published"
  return item.HasDraft ? "draft" : "none"
}

const TO_SERVER: Record<CatalogStatus, ExerciseStatus> = {
  none: "none", draft: "draft_only", changed: "changed", published: "published", archived: "archived",
}

/**
 * A table row after a bulk action changed its task: the archive mark and the update time come from the
 * changed card; the list-only fields (author, difficulty, the caller's rights) stay. An unarchived task gets its
 * status from the card.
 */
export function mergeCardIntoRow(row: ExerciseListItem, card: Exercise): ExerciseListItem {
  const archiveChanged = Boolean(row.ArchivedAt) !== Boolean(card.ArchivedAt)
  return {
    ...row, ArchivedAt: card.ArchivedAt, UpdatedAt: card.UpdatedAt || row.UpdatedAt,
    Status: card.ArchivedAt ? "archived" : archiveChanged || row.Status === "archived" ? TO_SERVER[headerStatus(card)] : row.Status,
  }
}

/** The same status for the exercise card, which knows whether the draft really differs. */
export function headerStatus(exercise: { ArchivedAt: string | null; PublishedVersionID: string | null; DraftVersionID: string | null; HasChanges: boolean }): CatalogStatus {
  if (exercise.ArchivedAt) return "archived"
  if (exercise.PublishedVersionID) return exercise.HasChanges ? "changed" : "published"
  return exercise.DraftVersionID ? "draft" : "none"
}

/** A status the table filters by (several at once; none chosen = every active task). */
export type StatusFilter = "published" | "changed" | "draft" | "archived"
export const STATUS_FILTERS: StatusFilter[] = ["published", "changed", "draft", "archived"]

const STATUS_PARAM: Record<StatusFilter, ExerciseStatus> = {
  published: "published", changed: "changed", draft: "draft_only", archived: "archived",
}

/** Server statuses of the chosen ones; archived among them lists archived tasks too (alone: only those). */
export function statusQuery(statuses: StatusFilter[]): string[] {
  return statuses.map((status) => STATUS_PARAM[status])
}

/** Difficulty levels, easiest first: the average is shown as the level it rounds to. */
export const DIFFICULTY_LEVELS = ["elementary", "easy", "medium", "hard", "expert"] as const
export type DifficultyLevel = (typeof DIFFICULTY_LEVELS)[number]

/** The level (1..5) an average rounds to (half up, like the server filter). */
export function difficultyLevel(average: number): number {
  return Math.min(5, Math.max(1, Math.floor(average + 0.5)))
}

/** The level name of an average. */
export function difficultyName(average: number): DifficultyLevel {
  return DIFFICULTY_LEVELS[difficultyLevel(average) - 1]
}

/** The server accepts up to 100 events and 100 authors per request. */
export const MAX_EVENTS = 100
export const MAX_AUTHORS = 100

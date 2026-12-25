import { describe, expect, it } from "vitest"
import type { Exercise, ExerciseListItem } from "@/api/exercises/catalog"
import { LIST_EXTRAS, OWNERSHIP } from "@/test/exerciseFixtures"
import { catalogStatus, difficultyLevel, difficultyName, mergeCardIntoRow, statusQuery } from "./catalogList"

function row(id: string, patch: Partial<ExerciseListItem> = {}): ExerciseListItem {
  return {
    ...OWNERSHIP, ...LIST_EXTRAS, ID: id, Name: id, Description: "", Tags: [], HasDraft: false, HasPublished: true, Status: null,
    ArchivedAt: null, CreatedAt: "2026-01-01T00:00:00Z", UpdatedAt: "2026-01-01T00:00:00Z", ...patch,
  }
}

describe("catalogStatus", () => {
  it("uses the server status when present", () => {
    expect(catalogStatus({ ArchivedAt: null, HasDraft: true, HasPublished: true, Status: "published" })).toBe("published")
    expect(catalogStatus({ ArchivedAt: null, HasDraft: true, HasPublished: false, Status: "draft_only" })).toBe("draft")
    expect(catalogStatus({ ArchivedAt: null, HasDraft: false, HasPublished: false, Status: "changed" })).toBe("changed")
  })

  it("gives one status per row", () => {
    expect(catalogStatus({ ArchivedAt: null, HasDraft: false, HasPublished: true })).toBe("published")
    expect(catalogStatus({ ArchivedAt: null, HasDraft: true, HasPublished: true })).toBe("changed")
    expect(catalogStatus({ ArchivedAt: null, HasDraft: true, HasPublished: false })).toBe("draft")
    expect(catalogStatus({ ArchivedAt: null, HasDraft: false, HasPublished: false })).toBe("none")
  })

  it("puts archive above the version state", () => {
    expect(catalogStatus({ ArchivedAt: "2026-09-01T00:00:00Z", HasDraft: true, HasPublished: true })).toBe("archived")
  })
})

describe("difficulty level", () => {
  it("rounds the average half up to a level 1..5", () => {
    expect(difficultyLevel(1)).toBe(1)
    expect(difficultyLevel(2.49)).toBe(2)
    expect(difficultyLevel(2.5)).toBe(3)
    expect(difficultyLevel(5.5)).toBe(5)
    expect(difficultyLevel(0.2)).toBe(1)
    expect(difficultyLevel(9)).toBe(5)
    expect(difficultyName(3.33)).toBe("medium")
    expect(difficultyName(3.5)).toBe("hard")
  })
})

describe("mergeCardIntoRow", () => {
  const card = (patch: Partial<Exercise>): Exercise => ({
    ...OWNERSHIP, ID: "a", Name: "a", Description: "", Tags: [], DraftVersionID: null, PublishedVersionID: "v1", ArchivedAt: null, HasChanges: false,
    CreatedAt: "", CreatedBy: null, UpdatedAt: "2026-10-19T10:00:00Z", UpdatedBy: null, ...patch,
  })

  it("takes the archive mark and the update time from the changed card, keeps the row's own fields", () => {
    const permissions = { CanRead: true, CanViewFlags: true, CanCopy: true, CanArchive: true, CanTest: true, CanViewUsage: true, CanUse: true, CanRequestResources: true, CanDownloadFiles: true, CanEdit: true, CanPublish: true, CanDelete: true, CanManageAccess: true, CanPropose: false, CanExport: true }
    const merged = mergeCardIntoRow(row("a", { Status: "published", AuthorName: "Ann", AvgDifficulty: 3, Permissions: permissions }),
      card({ ArchivedAt: "2026-10-19T10:00:00Z" }))
    expect(merged).toMatchObject({ ArchivedAt: "2026-10-19T10:00:00Z", Status: "archived", AuthorName: "Ann", AvgDifficulty: 3, Permissions: permissions })
  })

  it("derives the status of an unarchived task from its card", () => {
    expect(mergeCardIntoRow(row("a", { Status: "archived", ArchivedAt: "x" }), card({ HasChanges: true })).Status).toBe("changed")
    expect(mergeCardIntoRow(row("a", { Status: "archived", ArchivedAt: "x" }), card({})).Status).toBe("published")
    expect(mergeCardIntoRow(row("a", { Status: "archived", ArchivedAt: "x" }), card({ PublishedVersionID: null, DraftVersionID: "d" })).Status).toBe("draft_only")
  })

  it("keeps the row's status when the archive mark did not change", () => {
    expect(mergeCardIntoRow(row("a", { Status: "changed" }), card({})).Status).toBe("changed")
  })
})

describe("statusQuery", () => {
  it("maps status filters to the server values", () => {
    expect(statusQuery([])).toEqual([])
    expect(statusQuery(["published", "changed", "draft", "archived"])).toEqual(["published", "changed", "draft_only", "archived"])
  })
})

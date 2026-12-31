import { describe, expect, it } from "vitest"
import { fromPrefs, toPrefs } from "./view"

const all = ["user", "email", "role", "status"]
describe("the view as server prefs", () => {
  it("writes the shown order, the hidden keys, widths, sort and page size", () => {
    expect(toPrefs({ cols: ["user", "role"], widths: { role: 220 }, sort: "name", dir: "desc", size: "25" }, all, "user", all)).toEqual({
      ColumnOrder: ["user", "role"], Hidden: ["email", "status"], ColumnWidths: { role: 220 }, Sort: { Key: "name", Dir: "desc" }, PageSize: 25,
    })
    expect(toPrefs({}, all, "user", all)).toMatchObject({ ColumnOrder: all, Hidden: [], Sort: null, PageSize: 0 })
  })
  it("reads prefs back, keeping the identity first and showing a new column after the one it follows by default", () => {
    const view = fromPrefs({ ColumnOrder: ["role", "user"], Hidden: ["status"], Sort: { Key: "role", Dir: "asc" }, PageSize: 100 }, [...all, "created"], "user")
    expect(view.cols).toEqual(["user", "role", "created", "email"])
    expect(view.sort).toBe("role")
    expect(view.size).toBe("100")
  })
})

describe("a column the saved view has never seen", () => {
  const keys = ["name", "status", "openTo", "author"]
  it("stands after the column before it, in a saved order too", () => {
    const view = fromPrefs({ ColumnOrder: ["name", "author", "status"], Hidden: [], Sort: null, PageSize: 0 } as never, keys, "name")
    expect(view.cols).toEqual(["name", "author", "status", "openTo"])
    const other = fromPrefs({ ColumnOrder: ["name", "status", "author"], Hidden: [], Sort: null, PageSize: 0 } as never, keys, "name")
    expect(other.cols).toEqual(["name", "status", "openTo", "author"])
  })
  it("stays off when the table keeps it off by default", () => {
    expect(fromPrefs({ ColumnOrder: ["name", "status", "author"], Hidden: [], Sort: null, PageSize: 0 } as never, keys, "name", ["name", "status", "author"]).cols).toEqual(["name", "status", "author"])
  })
  it("stays off when the person has switched it off", () => {
    expect(fromPrefs({ ColumnOrder: ["name", "status", "author"], Hidden: ["openTo"], Sort: null, PageSize: 0 } as never, keys, "name").cols).toEqual(["name", "status", "author"])
  })
})

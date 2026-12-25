import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))

import type { DeployStatus } from "@/api/exercises/deploy"
import { ModuleIntro } from "./ModuleIntro"

describe("ModuleIntro", () => {
  it("shows the drawn cover as the participant sees it: without the author's note", () => {
    render(<ModuleIntro narrative={{ Files: [{ FileID: "f1", Name: "a.txt", Size: 1 }] } as never} name="Web" status={{} as DeployStatus} labReady={false} openingKey={null} onOpenExternal={() => {}} />)
    expect(screen.getByTestId("auto-cover")).toBeInTheDocument()
    expect(screen.queryByText("ed.a.general.cover.auto")).not.toBeInTheDocument()
  })
})

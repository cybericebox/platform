import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import type { DeployListItem } from "@/api/exercises/deploy"
import { StandMark } from "./StandMark"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

const lab = { DeployID: "d1", ExerciseID: "m1", Expired: false } as DeployListItem

describe("StandMark", () => {
  it("marks only the module whose lab runs and leads to it", () => {
    render(<StandMark moduleId="m1" labs={[lab]} />)
    expect(screen.getByRole("link", { name: "exercises.stand.tooltip" })).toHaveAttribute("href", "/test?exercise=m1&deploy=d1")
  })

  it("is absent for another module and for a lab whose time ran out", () => {
    const { container } = render(<><StandMark moduleId="m2" labs={[lab]} /><StandMark moduleId="m1" labs={[{ ...lab, Expired: true }]} /></>)
    expect(container).toBeEmptyDOMElement()
  })
})

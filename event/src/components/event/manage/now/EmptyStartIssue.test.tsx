// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {EmptyStartIssue} from "./EmptyStartIssue";

vi.mock("next/link", () => ({default: ({href, children, ...props}: {href: string; children: React.ReactNode}) => <a href={href} {...props}>{children}</a>}));

afterEach(cleanup);

const now = Date.parse("2026-12-26T12:00:00Z");
const empty = {PartID: "p1", PartName: "Фінал", Since: "2026-12-26T11:00:00Z", Reason: "hidden" as const, OpensAt: null, ModuleIDs: ["a", "b"]};

describe("a part that starts with nothing to see", () => {
    it("says which part and why, and leads to the modules selected", () => {
        render(<EmptyStartIssue empty={empty} now={now} />);
        const link = screen.getByRole("link");
        expect(link.getAttribute("href")).toBe("/manage/modules?select=a,b");
        expect(link.textContent).toContain("«Фінал»: учасники не бачать жодного завдання");
        expect(link.textContent).toContain("Усі завдання приховані.");
        expect(link.textContent).toContain("Показати завдання");
    });

    it("speaks of the future before the part opens, and offers to add a module when there is none", () => {
        render(<EmptyStartIssue empty={{...empty, PartID: null, PartName: "", Since: "2026-12-26T18:00:00Z", Reason: "no_modules", ModuleIDs: []}} now={now} />);
        const link = screen.getByRole("link");
        expect(link.getAttribute("href")).toBe("/manage/modules?add=1");
        expect(link.textContent).toContain("учасники не побачать жодного завдання");
        expect(link.textContent).toContain("Додати модуль");
    });
});

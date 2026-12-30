// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const demo = vi.hoisted(() => ({active: true, state: {status: 2, agreed: {} as Record<string, string>}, update: vi.fn()}));
vi.mock("./ParticipantPreview", () => ({useParticipantPreview: () => demo}));
vi.mock("@/api/manage", () => ({getManagePages: async () => [{ID: "p1", Slug: "rules", Title: "Правила", PublishedAt: "2026-01-01T00:00:00Z"}]}));
vi.mock("@/api/managePageGates", () => ({getPageGate: async () => ({Blocks: ["challenge.view"], AgreeText: "", AgreedText: "", AgreeAlign: "left"})}));
import {DemoPageConfirm} from "./demoGates";

afterEach(() => { cleanup(); vi.clearAllMocks(); demo.state.agreed = {}; });
const open = () => render(<QueryClientProvider client={new QueryClient()}><DemoPageConfirm eventID="e" slug="rules" /></QueryClientProvider>);

it("agrees inside the demonstration only", async () => {
    open();
    fireEvent.click(await screen.findByRole("button"));
    expect(demo.update).toHaveBeenCalledWith({agreed: {rules: expect.any(String)}});
});

it("says agreed once it is", async () => {
    demo.state.agreed = {rules: "2026-12-29T10:00:00Z"};
    open();
    expect(await screen.findByRole("button", {name: "Погоджено"})).toBeTruthy();
    expect(screen.getByRole("link", {name: "Відкрити завдання"}).getAttribute("href")).toBe("/challenges");
});

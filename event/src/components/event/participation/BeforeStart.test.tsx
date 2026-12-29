// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";

vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => ({available: false})}));
vi.mock("@/components/event/ParticipantShell", () => ({useParticipantContext: () => ({participantInfo: {AgreedPages: [{Slug: "rules", Title: "Правила", AgreedAt: "2026-12-29T09:15:00Z"}]}})}));
const {BeforeStart} = await import("./BeforeStart");

afterEach(cleanup);

it("keeps an agreed page in the list as done, with when", () => {
    const {container} = render(<BeforeStart todos={[]} />);
    expect(screen.getByText("Правила")).toBeTruthy();
    expect(screen.getByText(/ви погодили .*2026/)).toBeTruthy();
    expect(container.querySelector("li.is-done")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
});

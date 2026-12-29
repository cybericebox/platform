// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {SignedInHint} from "@/utils/signedInHint";

vi.mock("next/navigation", () => ({useRouter: () => ({push: vi.fn(), replace: vi.fn()}), usePathname: () => "/"}));
vi.mock("@/api/clientAuth", () => ({getCurrentUser: () => new Promise(() => {}), getJoinStatus: () => new Promise(() => {}), getInvitationInfo: () => new Promise(() => {}), getParticipation: () => new Promise(() => {})}));
const {ActionBlock} = await import("./ActionBlock");

afterEach(cleanup);

const view = (hinted: boolean) => render(<SignedInHint value={hinted}><QueryClientProvider client={new QueryClient()}>
    <ActionBlock id="join" title="" text="" actions={[{label: "Приєднатися", kind: "join_event"}]} registrationOpen joinPolicy="" startAt="2099-01-01T00:00:00Z" finishAt="2099-01-02T00:00:00Z" eventID="e1" />
</QueryClientProvider></SignedInHint>);

describe("the join button of the main page", () => {
    it("comes with the page for a visitor with no sign of a session", () => {
        view(false);
        expect(screen.getByRole("link", {name: "Приєднатися"}).getAttribute("href")).toBe("/join");
    });
    it("is held for somebody signed in until it is known what they read there", () => {
        view(true);
        expect(screen.queryByRole("link", {name: "Приєднатися"})).toBeNull();
    });
});

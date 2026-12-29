// @vitest-environment jsdom
// The frame goes by the person, not by the page: a participant and an organiser are inside on every page, everybody
// else is outside, and an organiser reads the main page as a guest only through its own address.
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {ReactNode} from "react";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {GuestShell} from "./GuestShell";

const state = vi.hoisted(() => ({path: "/", staff: false}));
vi.mock("next/navigation", () => ({usePathname: () => state.path, useRouter: () => ({push: vi.fn(), replace: vi.fn()})}));
vi.mock("./ParticipantPreview", () => ({useParticipantPreview: () => ({active: false, state: null, config: null})}));
vi.mock("./useStaffAccess", () => ({useStaffAccess: (_: string, enabled: boolean) => ({staff: enabled && state.staff, pending: false})}));
vi.mock("./ParticipantTower", () => ({ParticipantFrame: ({children}: {children: ReactNode}) => <div data-testid="inside">{children}</div>}));
vi.mock("./EventNavigation", () => ({EventNavbar: ({authenticated}: {authenticated: boolean}) => <nav data-testid="outside" data-signed={String(authenticated)} />}));
vi.mock("./EventFooter", () => ({EventFooter: () => null}));
vi.mock("./SiteBanners", () => ({SiteBannerBar: () => null}));
vi.mock("./MissingFieldsNotice", () => ({MissingFieldsNotice: () => null}));
vi.mock("./forms/RequirementPresentations", () => ({RequirementPresentations: () => null}));
vi.mock("./vpn/EventVpn", () => ({EventVpnProvider: ({children}: {children: ReactNode}) => children}));

const event = {EventID: "e", Tag: "t", Name: "Event", Participation: 1, Theme: {}} as PublicEventInfo;
const participant = {event, participantInfo: {} as never, ownTeam: null};
const pages = ["/", "/rules", "/challenges", "/join"];

function frame(props: {authenticated: boolean; participant?: typeof participant | null}) {
    cleanup();
    render(<QueryClientProvider client={new QueryClient()}><GuestShell event={event} {...props}>page</GuestShell></QueryClientProvider>);
    return screen.queryByTestId("inside") ? "inside" : "outside";
}

describe("the frame of a page", () => {
    afterEach(() => { cleanup(); state.staff = false; state.path = "/"; window.history.replaceState(null, "", "/"); });

    it.each(pages)("is outside for a guest and for who has only signed in or applied (%s)", path => {
        state.path = path;
        expect(frame({authenticated: false})).toBe("outside");
        expect(frame({authenticated: true})).toBe("outside");
    });

    it.each(pages)("is inside for a participant and for an organiser (%s)", path => {
        state.path = path;
        expect(frame({authenticated: true, participant})).toBe("inside");
        state.staff = true;
        expect(frame({authenticated: true})).toBe("inside");
    });

    it("shows an organiser the main page as a guest sees it by its own address", () => {
        state.staff = true;
        window.history.replaceState(null, "", "/?view=guest");
        expect(frame({authenticated: true, participant})).toBe("outside");
        expect(screen.getByTestId("outside").getAttribute("data-signed")).toBe("false");
    });
});

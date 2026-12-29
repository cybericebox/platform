// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {t} from "@/i18n/t";
import {NoMainPage} from "./NoMainPage";

const state = vi.hoisted(() => ({user: null as unknown, join: 0, staff: false, invited: false, path: "/", preview: null as null | {status: number; signIn?: boolean}, update: vi.fn(), replace: vi.fn(), leave: vi.fn()}));
vi.mock("next/navigation", () => ({useRouter: () => ({replace: state.replace}), usePathname: () => state.path, useSearchParams: () => new URLSearchParams(window.location.search)}));
vi.mock("next/link", () => ({default: ({href, children, ...rest}: {href: string; children: React.ReactNode}) => <a href={href} {...rest}>{children}</a>}));
vi.mock("@/api/clientAuth", () => ({getCurrentUser: async () => state.user, getJoinStatus: async () => state.join, getInvitationInfo: async () => ({Invited: state.invited, Status: state.join})}));
vi.mock("@/components/event/ParticipantPreview", () => ({useParticipantPreview: () => ({active: !!state.preview, state: state.preview, update: state.update})}));
vi.mock("../useStaffAccess", () => ({useStaffAccess: () => ({staff: state.staff, pending: false})}));
vi.mock("../EventLoading", () => ({EventLoading: () => null}));
vi.mock("../join/JoinPreview", () => ({JoinPreview: () => <p>join page</p>}));
vi.mock("@/utils/signInRedirect", () => ({signInHref: () => "https://id.test/sign-in?return_to=x"}));
vi.mock("./leaveTo", () => ({leaveTo: (url: string) => state.leave(url)}));

const event = {EventID: "e", Name: "Захід", StartTime: "2099-01-01T10:00:00Z", FinishTime: null as string | null, Participation: 1, Registration: 2, CanViewResults: false};

afterEach(() => {cleanup(); vi.clearAllMocks(); Object.assign(state, {user: null, join: 0, staff: false, invited: false, path: "/", preview: null}); window.history.replaceState(null, "", "/");});
const mount = (extra: Partial<typeof event> = {}) => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><NoMainPage event={{...event, ...extra} as never} /></QueryClientProvider>);
const signedIn = (join: number) => Object.assign(state, {user: {ID: "u"}, join});

it("sends a guest to sign in at once", async () => {
    mount();
    await waitFor(() => expect(state.leave).toHaveBeenCalledWith("https://id.test/sign-in?return_to=x"));
    expect(screen.queryByRole("heading")).toBeNull();
});

it.each([[2, false], [0, true]])("sends participants and staff to the tasks (status %s, staff %s)", async (join, staff) => {
    signedIn(join);
    state.staff = staff;
    mount();
    await waitFor(() => expect(state.replace).toHaveBeenCalledWith("/challenges"));
});

it("sends one who does not take part to the join page", async () => {
    signedIn(0);
    mount();
    await waitFor(() => expect(state.replace).toHaveBeenCalledWith("/join"));
});

it("does not send back one who has just closed the join page", async () => {
    window.history.replaceState(null, "", "/?from=join");
    signedIn(0);
    mount();
    expect((await screen.findByRole("link", {name: t("content.landing.join")})).getAttribute("href")).toBe("/join");
    expect(state.replace).not.toHaveBeenCalled();
});

it.each([
    [0, {Registration: 0}, "content.noMain.closed"],
    [1, {}, "content.noMain.pending"],
    [3, {}, "content.noMain.rejected"],
    [0, {FinishTime: "2000-01-01T00:00:00Z"}, "content.noMain.finished"],
])("says calmly where one stands (status %s %o)", async (join, extra, key) => {
    signedIn(join);
    mount(extra);
    expect(await screen.findByText(t(key))).toBeTruthy();
    expect(screen.getByRole("heading", {name: "Захід"})).toBeTruthy();
    expect(state.replace).not.toHaveBeenCalled();
    expect(state.leave).not.toHaveBeenCalled();
});

it("leads the invited to the invitation", async () => {
    signedIn(1);
    state.invited = true;
    mount();
    await waitFor(() => expect(state.replace).toHaveBeenCalledWith("/invite"));
});

it("stays out of the way behind the join and invitation pages", () => {
    state.path = "/join";
    const {container} = mount();
    expect(container.textContent).toBe("");
    expect(state.leave).not.toHaveBeenCalled();
});

it("tells the staff looking as a guest where a guest goes", () => {
    state.preview = {status: 0};
    mount();
    expect(screen.getByText("join page")).toBeTruthy();
    expect(state.update).toHaveBeenCalledWith({signIn: true});
    expect(state.leave).not.toHaveBeenCalled();
});

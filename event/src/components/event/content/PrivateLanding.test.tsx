// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {plainTextRichText} from "./richTextState";
import {PrivateLanding} from "./PrivateLanding";

const shown = vi.hoisted(() => ({event: {EventID: "event-1", Name: "Подія", PreviewPicture: ""} as Record<string, unknown>, page: vi.fn()}));
vi.mock("@/components/event/PrivateEventBootstrap", () => ({usePrivateEvent: () => shown.event}));
vi.mock("@/api/clientEventPage", () => ({getVisiblePage: shown.page}));
vi.mock("./ParticipantToTasks", () => ({ParticipantToTasks: ({children}: {children: React.ReactNode}) => children}));
vi.mock("./LandingJoin", () => ({LandingJoin: () => null}));
vi.mock("./NoMainPage", () => ({NoMainPage: () => <p>Без головної</p>}));
vi.mock("@/api/manage", async original => ({...await original<typeof import("@/api/manage")>(),getManageContent: vi.fn(() => new Promise(() => {}))}));

afterEach(cleanup);
describe("PrivateLanding", () => {
    it("shows the saved editor document immediately when navigating from management", () => {
        const client = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: 60_000}}});
        client.setQueryData(["event-management-content", "event-1"], {
            Landing: {blocks: [{id: "saved", type: "text", richText: plainTextRichText("Збережений банер")}]}, Variables: {},
        });
        render(<QueryClientProvider client={client}><PrivateLanding /></QueryClientProvider>);
        expect(screen.getByText("Збережений банер")).toBeTruthy();
        expect(screen.queryByRole("status", {name: "Завантажуємо головну сторінку…"})).toBeNull();
    });

    it("reads the published page of an open event as the person may read it, never the page of the editor", async () => {
        const {getManageContent} = await import("@/api/manage");
        vi.mocked(getManageContent).mockClear();
        const draw = async (blocks: unknown[]) => {
            shown.event = {EventID: "event-1", Name: "Подія", PreviewPicture: "", Status: 2, Registration: 0};
            shown.page.mockResolvedValueOnce({Page: {Slug: "_landing", Title: "Подія", Document: {blocks}}, Variables: {}, ServerNow: new Date().toISOString(), NextChangeAt: null});
            render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><PrivateLanding /></QueryClientProvider>);
        };
        await draw([{id: "one", type: "text", richText: plainTextRichText("Для своїх")}]);
        expect(await screen.findByText("Для своїх")).toBeTruthy();
        expect(shown.page).toHaveBeenCalledWith("event-1", "_landing");
        cleanup();
        await draw([]);
        expect(await screen.findByText("Без головної")).toBeTruthy();
        expect(getManageContent).not.toHaveBeenCalled();
    });
});

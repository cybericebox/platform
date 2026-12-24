// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {CrashFrame} from "./CrashFrame";
import {FrameBoundary} from "./FrameBoundary";

const api = vi.hoisted(() => ({event: vi.fn()}));
vi.mock("@/api/clientEventInfo", () => ({getClientEventInfo: api.event}));
vi.mock("./AppShell", () => ({AppShell: ({children, crash}: {children: React.ReactNode; crash?: boolean}) => <div data-testid="site-shell" data-crash={String(crash)}>{children}</div>}));
vi.mock("next/navigation", () => ({usePathname: () => "/", useRouter: () => ({})}));

afterEach(() => {cleanup(); vi.restoreAllMocks(); api.event.mockReset();});

const frame = () => render(<QueryClientProvider client={new QueryClient()}><CrashFrame><p>error text</p></CrashFrame></QueryClientProvider>);

describe("the frame of the global error screen", () => {
    it("stands as a bare bar with the logo link while the event is unknown, with the error readable", () => {
        api.event.mockReturnValue(new Promise(() => {}));
        frame();
        expect(screen.getByRole("banner").querySelector("a")!.getAttribute("href")).toBe("/");
        expect(screen.getByRole("main").textContent).toBe("error text");
    });

    it("is the usual site frame once the event is read", async () => {
        api.event.mockResolvedValue({EventID: "e1", Name: "Cup", LogoURL: "", Theme: {Brand: "#111111", AccentLight: "#222222", AccentDark: "#333333", AccentLive: "#444444"}});
        frame();
        const shell = await screen.findByTestId("site-shell");
        expect(shell.dataset.crash).toBe("true");
        expect(shell.textContent).toBe("error text");
        expect(document.documentElement.style.getPropertyValue("--ev-brand")).toBe("#111111");
    });

    it("a throwing frame leaves the bare bar and the same error text", () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const Broken = (): never => { throw new Error("frame broke"); };
        render(<FrameBoundary content={<p>error text</p>}><Broken /></FrameBoundary>);
        expect(screen.getByRole("banner")).toBeTruthy();
        expect(screen.getByRole("main").textContent).toBe("error text");
    });
});

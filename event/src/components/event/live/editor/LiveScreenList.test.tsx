// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider, useQuery} from "@tanstack/react-query";
import type {LiveScreens} from "@/api/manageLive";
import {LiveScreenList} from "./LiveScreenList";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };

const api = vi.hoisted(() => ({create: vi.fn(), editor: vi.fn(), mark: vi.fn()}));
vi.mock("@/api/manageLive", async importOriginal => ({...await importOriginal<typeof import("@/api/manageLive")>(),
    createLiveScreen: api.create, setLiveParticipantScreen: api.mark, getLiveScreenEditor: api.editor}));
vi.mock("@/components/event/live/useLiveResults", () => ({useLiveResults: () => ({results: {data: undefined}})}));
vi.mock("./LiveMiniature", () => ({LiveMiniature: () => <span data-testid="thumb" />}));
vi.mock("./LiveScreenLinksDialog", () => ({LiveScreenLinksDialog: ({screenID}: {screenID: string}) => <div role="dialog">link of {screenID}</div>}));

const summary = (ID: string, Name: string, more: Partial<LiveScreens["Screens"][number]> = {}) => ({ID, Name, Position: 0, Version: 1, Format: "rating" as const, Standard: false, Published: true, ShownToParticipants: false, HasDraft: false, UpdatedAt: "2026-10-22T10:00:00Z", Link: null, ...more});
const screens: LiveScreens = {Max: 10, LinksVisible: true, Screens: [
    summary("a", "Екран 1", {Link: {ID: "l", CreatedAt: "2026-10-22T10:00:00Z", ExpiresAt: null}}),
    summary("b", "Бокові", {Format: "rating" as const, Standard: false, Published: true, ShownToParticipants: false, HasDraft: true, Link: {ID: "m", CreatedAt: "2026-10-22T10:00:00Z", ExpiresAt: "2020-01-01T00:00:00Z"}}),
]};

afterEach(cleanup);
beforeEach(() => {api.create.mockReset(); api.editor.mockReset().mockResolvedValue({Published: {}});});

function mount(value = screens, canManage = true) {
    const onOpen = vi.fn(), onChanged = vi.fn();
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
        <LiveScreenList event={{EventID: "e"} as never} canManage={canManage} screens={value} onChanged={onChanged} onOpen={onOpen} />
    </QueryClientProvider>);
    return {onOpen, onChanged};
}
const menu = async (name: string) => fireEvent.pointerDown(screen.getByRole("button", {name: `Дії з екраном «${name}»`}), {button: 0, ctrlKey: false});

describe("the list of live screens", () => {
    it("shows each screen with its picture, state and link, and opens it", async () => {
        mount();
        expect(screen.getByRole("link", {name: "Екран 1"}).getAttribute("href")).toBe("/manage/results/screens?screen=a");
        expect(screen.getByText("Є посилання")).toBeTruthy();
        expect(screen.getByText("Посилання прострочене")).toBeTruthy();
        expect(screen.getByText("Є неопубліковані зміни")).toBeTruthy();
        await waitFor(() => expect(screen.getAllByTestId("thumb")).toHaveLength(2));
    });

    it("gives the screen's link from its «⋯»", async () => {
        mount();
        await menu("Бокові");
        fireEvent.click(await screen.findByRole("menuitem", {name: "Посилання на екран"}));
        expect(screen.getByRole("dialog").textContent).toBe("link of b");
    });

    it("asks the name of a new screen and opens it", async () => {
        api.create.mockResolvedValue(summary("c", "Зала"));
        const {onOpen, onChanged} = mount();
        fireEvent.click(screen.getByRole("button", {name: "Новий екран"}));
        const name = screen.getByLabelText("Назва екрана") as HTMLInputElement;
        expect(name.value).toBe("Екран 3");
        fireEvent.change(name, {target: {value: " Зала "}});
        fireEvent.click(screen.getByRole("button", {name: "Створити"}));
        await waitFor(() => expect(onOpen).toHaveBeenCalledWith("c"));
        expect(api.create).toHaveBeenCalledWith("e", {Name: "Зала"});
        expect(onChanged).toHaveBeenCalled();
    });

    it("shows who sees a screen and moves the mark at once", async () => {
        api.mark.mockReturnValue(new Promise(() => {}));
        const marked = {...screens, Screens: [{...screens.Screens[0], Standard: true, ShownToParticipants: true}, screens.Screens[1]]};
        const client = new QueryClient();
        client.setQueryData(["event-live-screens", "e"], marked);
        function Cached() {
            const {data} = useQuery<LiveScreens>({queryKey: ["event-live-screens", "e"], queryFn: () => marked, staleTime: Infinity});
            return <LiveScreenList event={{EventID: "e"} as never} canManage screens={data!} onChanged={vi.fn()} onOpen={vi.fn()} />;
        }
        render(<QueryClientProvider client={client}><Cached /></QueryClientProvider>);
        await menu("Бокові");
        fireEvent.click(await screen.findByRole("menuitem", {name: "Показувати учасникам"}));
        await waitFor(() => expect(screen.getByText("Бачать учасники").closest("li")?.textContent).toContain("Бокові"));
        expect(api.mark).toHaveBeenCalledWith("e", "b");
        await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
        // The standard and the marked screen stay: no «delete», no second mark.
        await menu("Бокові");
        expect(await screen.findByRole("menuitem", {name: "Редагувати"})).toBeTruthy();
        expect(screen.queryByRole("menuitem", {name: "Видалити екран"})).toBeNull();
        expect(screen.queryByRole("menuitem", {name: "Показувати учасникам"})).toBeNull();
    });

    it("heads the list with the standard screen and says when participants read an own page instead", () => {
        const value = {...screens, Screens: [screens.Screens[0], {...screens.Screens[1], Standard: true, ShownToParticipants: true}]};
        render(<QueryClientProvider client={new QueryClient()}>
            <LiveScreenList event={{EventID: "e", ResultsPageOwn: true, ResultsPage: "final"} as never} canManage screens={value} onChanged={vi.fn()} onOpen={vi.fn()} />
        </QueryClientProvider>);
        expect(screen.getAllByRole("listitem")[0].textContent).toContain("Бокові");
        expect(screen.getByRole("link", {name: "Учасники бачать свою сторінку «Результати»"}).getAttribute("href")).toBe("/final");
    });

    it("lets read-only staff only look, without the link mark when the server hides links", async () => {
        mount({...screens, LinksVisible: false}, false);
        expect(screen.queryByRole("button", {name: "Новий екран"})).toBeNull();
        expect(screen.queryByText("Є посилання")).toBeNull();
        await menu("Екран 1");
        expect(await screen.findByRole("menuitem", {name: "Переглянути"})).toBeTruthy();
        expect(screen.queryByRole("menuitem", {name: "Посилання на екран"})).toBeNull();
    });
});

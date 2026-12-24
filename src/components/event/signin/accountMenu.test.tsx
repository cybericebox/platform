// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {afterEach, expect, it, vi} from "vitest";

const api = vi.hoisted(() => ({user: vi.fn(), catalog: vi.fn()}));
vi.mock("next/navigation", () => ({usePathname: () => "/", useRouter: () => ({push: () => {}, refresh: () => {}})}));
vi.mock("@/api/clientAuth", () => ({getCurrentUser: () => api.user(), getCatalogAccess: () => api.catalog(), profilePictureUrl: () => undefined}));
vi.mock("@/components/event/useStaffAccess", () => ({useStaffAccess: () => ({staff: false, pending: false})}));
vi.mock("@/components/event/EventBrandLogo", () => ({EventBrandLogo: () => null}));

import {AccountMenu} from "@/components/event/EventNavigation";

afterEach(() => {cleanup(); vi.clearAllMocks();});

it("leads nowhere outside the event for a sign-in with a code, and says the profile can be finished later", async () => {
    api.user.mockResolvedValue({ID: "u1", FirstName: "Оля", LastName: "Бондар", Email: "", Picture: "", Role: "user", EventOnly: "e1", ProfileUnfinished: true});
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
        <AccountMenu event={{EventID: "e1", Tag: "cup", Name: "Cup"} as never} approved pinned theme={false} />
    </QueryClientProvider>);
    fireEvent.keyDown(screen.getByRole("button", {name: "Меню облікового запису"}), {key: "ArrowDown"});
    expect(await screen.findByText("Оля Бондар")).toBeTruthy();
    expect(screen.getByText("Завершіть профіль пізніше")).toBeTruthy();
    expect(screen.getByRole("menuitem", {name: "Вийти"})).toBeTruthy();
    expect(screen.queryAllByRole("link").map(link => link.getAttribute("href")).filter(href => href?.includes("id.") || href?.includes("exercises.") || href?.includes("admin."))).toEqual([]);
    expect(api.catalog).not.toHaveBeenCalled();
});

it("lists the platform links the person may open and the feedback link as menu items, on the participant pages too", async () => {
    api.user.mockResolvedValue({ID: "u1", FirstName: "Оля", LastName: "Бондар", Email: "o@example.test", Picture: "", Role: "admin"});
    api.catalog.mockResolvedValue(true);
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
        <AccountMenu event={{EventID: "e1", Tag: "cup", Name: "Cup"} as never} approved pinned theme={false} />
    </QueryClientProvider>);
    await screen.findByText("ОБ");
    fireEvent.keyDown(screen.getByRole("button", {name: "Меню облікового запису"}), {key: "ArrowDown"});
    await screen.findByRole("menuitem", {name: "Каталог завдань"});
    expect(screen.getAllByRole("menuitem").map(item => item.textContent)).toEqual(["Профіль", "Панель платформи", "Каталог завдань", "МоваУкраїнська", "Надіслати відгук", "Файли cookie", "Вийти"]);
});

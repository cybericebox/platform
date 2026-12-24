// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

vi.mock("@/utils/origins", () => ({idOrigin: "https://id.example.test", mainOrigin: "https://example.test", apiOrigin: "", eventOrigin: () => "", adminOrigin: "", exercisesOrigin: ""}));
const getCurrentUser = vi.fn();
vi.mock("@/api/clientAuth", () => ({getCurrentUser: () => getCurrentUser(), getCatalogAccess: () => Promise.resolve(false), profilePictureUrl: () => ""}));
vi.mock("@/components/user-menus/InboxButton", () => ({InboxButton: () => <button type="button">bell</button>}));
vi.mock("@/components/user-menus/AccountMenu", () => ({AccountMenu: () => <button type="button">account</button>}));

import {PlatformFrame} from "./PlatformFrame";

const frame = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><PlatformFrame><p>screen</p></PlatformFrame></QueryClientProvider>);

afterEach(() => {cleanup(); getCurrentUser.mockReset();});

describe("PlatformFrame", () => {
    it("gives a guest the platform's logo alone", async () => {
        getCurrentUser.mockResolvedValue(null);
        const {container} = frame();
        await vi.waitFor(() => expect(getCurrentUser).toHaveBeenCalled());
        expect(container.querySelector("header .ib-navbar__name")?.textContent).toBe("Cyber\u00A0ICE\u00A0Box");
        expect(screen.queryByRole("button")).toBeNull();
        expect(container.querySelector("main#main")?.textContent).toBe("screen");
    });

    it("gives a signed-in person the bell and the account menu", async () => {
        getCurrentUser.mockResolvedValue({ID: "u1", Email: "a@b.test", FirstName: "A", LastName: "B", Role: "user"});
        frame();
        expect(await screen.findByRole("button", {name: "bell"})).toBeTruthy();
        expect(screen.getByRole("button", {name: "account"})).toBeTruthy();
    });
});

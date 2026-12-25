// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const state = vi.hoisted(() => ({infra: false, status: "published"}));
vi.mock("@/api/manage", async original => ({
    ...(await original() as object),
    getManageConfig: async () => ({Participation: 1, Registration: 2, MaxTeamSize: 4, InfrastructureAllowed: state.infra}),
    getManageLifecycle: async () => ({Configured: true, Status: state.status, Infrastructure: {HasDynamicLabs: state.infra, CanStart: !state.infra}}),
    getManageContent: async () => ({Landing: {blocks: [{}]}, LandingDraft: null}),
}));
vi.mock("@/api/manageChallenges", async original => ({...(await original() as object), getEventExerciseAttachments: async () => [{Status: 0, Infrastructure: false}]}));
vi.mock("@/api/manageMail", async original => ({
    ...(await original() as object),
    getEventMailSettings: async () => ({Identity: {Sender: {Address: "a@b.c"}}, Inherited: {Sender: {Address: ""}}}),
}));

import {SetupCount} from "./SetupChip";

afterEach(cleanup);

function renderCount() {
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><SetupCount eventID="e1" /></QueryClientProvider>);
}

describe("SetupCount", () => {
    const count = () => document.querySelector(".event-setup-count");
    const settle = () => new Promise(resolve => setTimeout(resolve, 20));

    it("shows no number when all is done and published", async () => {
        state.infra = false;
        renderCount();
        await settle();
        expect(count()).toBeNull();
    });

    it("shows nothing once the event has started", async () => {
        for (const status of ["started", "finished", "withdrawn"]) {
            state.infra = false;
            state.status = status;
            renderCount();
            await settle();
            expect(count()).toBeNull();
            cleanup();
        }
        state.status = "published";
    });

    it("turns into a warning when a blocker exists", async () => {
        state.infra = true;
        renderCount();
        expect((await screen.findByRole("link", {name: /Є блокери/})).className).toContain("is-blocked");
    });
});

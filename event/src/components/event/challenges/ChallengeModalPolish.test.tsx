// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {runtimeFixture} from "@/test/labLifecycle";
import {fixtureChallenge} from "./fixtures/challengeFixture";

const vpn = vi.hoisted(() => ({available: true, connected: false, openVpn: vi.fn()}));
vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => vpn}));
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
vi.mock("@/api/taskOpenedBeacon", () => ({reportTaskOpened: () => {}}));
vi.mock("@/api/participantChallenges", async importOriginal => ({...await importOriginal<typeof import("@/api/participantChallenges")>(), getOwnChallengeLab: () => new Promise(() => {})}));
vi.mock("@/api/manageLabs", async importOriginal => ({
    ...await importOriginal<typeof import("@/api/manageLabs")>(),
    getModeratorChallengeLab: () => Promise.resolve({...runtimeFixture, Access: [
        {Device: "web", Port: 443, Protocol: "https", URL: "https://lab.example/panel"},
        {Device: "db", Port: 5432, Protocol: "tcp", URL: ""},
    ]}),
}));
vi.mock("./ChallengeSolvesTab", () => ({ChallengeSolvesTab: () => null}));

const {ChallengeModal} = await import("./ChallengeModal");

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(() => {cleanup(); vpn.available=true; vpn.connected=false; vpn.openVpn.mockReset();});

function readyClient(mode: "participant" | "moderators" = "participant") {
    const client = new QueryClient();
    client.setQueryData(["event-challenge-lab", mode, "e", fixtureChallenge.EventChallengeID], runtimeFixture);
    return client;
}
function renderModal(mode: "participant" | "moderators") {
    return render(<QueryClientProvider client={readyClient(mode)}>
        <ChallengeModal challenge={{...fixtureChallenge, SolveCount: 7}} eventID="e" mode={mode} teamMode finished={false} showDifficulty showHints hintChargeMode="reward" onClose={() => {}} onAccepted={() => {}} />
    </QueryClientProvider>);
}

describe("the solvers list", () => {
    it("is a second tab beside the task", () => {
        renderModal("participant");
        const tab = (name: RegExp) => screen.getByRole("tab", {name});
        expect(tab(/^Завдання/).getAttribute("aria-selected")).toBe("true");
        fireEvent.click(tab(/^Розвʼязали.*7/));
        expect(tab(/^Розвʼязали/).getAttribute("aria-selected")).toBe("true");
        fireEvent.click(tab(/^Завдання/));
        expect(tab(/^Завдання/).getAttribute("aria-selected")).toBe("true");
    });
});

describe("a task without a flag", () => {
    const show = (patch: Partial<typeof fixtureChallenge>) => render(<QueryClientProvider client={readyClient()}>
        <ChallengeModal challenge={{...fixtureChallenge, ...patch}} eventID="e" mode="participant" teamMode finished={false} showDifficulty showHints hintChargeMode="reward" onClose={() => {}} onAccepted={() => {}} />
    </QueryClientProvider>);
    const text = {...fixtureChallenge.Snapshot, answer: {type: "text" as const, input_hint: ""}};

    it("says it gives no points and, once done, that it is completed", () => {
        show({Snapshot: text, Points: 0, SolvedAt: null});
        expect(screen.getByText("без балів")).toBeTruthy();
        cleanup();
        show({Snapshot: text, Points: 0, SolvedAt: "2026-10-20T08:00:00Z"});
        expect(screen.getByText("Виконано")).toBeTruthy();
        expect(screen.queryByText("+0")).toBeNull();
    });
});

describe("moderators block", () => {
    it("holds what a moderator needs at the task, not the sentence the «?» already says", async () => {
        const {container} = renderModal("moderators");
        const block = await screen.findByRole("region", {name: "Лише для організаторів"});
        // folded until asked for
        expect(within(block).queryByRole("link")).toBeNull();
        fireEvent.click(within(block).getByRole("button", {name: "Лише для організаторів"}));
        expect(await within(block).findByText("Доступ: VPN, вебпосилання")).toBeTruthy();
        expect(within(block).queryByRole("heading")).toBeNull();
        expect(within(block).queryByText(/Відповіді надсилаються/)).toBeNull();
        // the one link leads to the panel, none to a service of the stand
        expect([...block.querySelectorAll("a")].map(link => link.getAttribute("href"))).toEqual(["/manage/modules"]);
        // no separate list of services and links
        expect(container.querySelector(".event-cmodal__hosts, .ib-copy")).toBeNull();
        expect(screen.queryByRole("heading", {name: "Сервіс"})).toBeNull();
    });

    it("stands under a task without a lab too: folded, with the way to the panel", async () => {
        render(<QueryClientProvider client={readyClient("moderators")}><ChallengeModal challenge={{...fixtureChallenge, Infrastructure: false}} eventID="e" mode="moderators" teamMode finished={false} showDifficulty showHints={false} onClose={() => {}} onAccepted={() => {}} /></QueryClientProvider>);
        const block = await screen.findByRole("region", {name: "Лише для організаторів"});
        // It stays as it was left on the task before.
        const toggle = within(block).getByRole("button", {name: "Лише для організаторів"});
        if (toggle.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
        expect(await within(block).findByRole("link", {name: "Завдання в панелі"})).toBeTruthy();
        expect(within(block).queryByText(/^Доступ:/)).toBeNull();
    });

    it("participants see the lab tag and VPN prompt without an automatic service list", () => {
        renderModal("participant");
        expect(screen.queryByRole("region", {name: "Лише для організаторів"})).toBeNull();
        expect(screen.queryByRole("heading", {name: /Сервіс|Підключення/})).toBeNull();
        expect(screen.getByLabelText("Стенд")).toBeTruthy();
        expect(screen.getByRole("button", {name: "Відкрити VPN"})).toBeTruthy();
    });
});

describe("challenge modal keyboard", () => {
    it("opens with the focus on the title, not in the flag input", () => {
        renderModal("participant");
        expect(document.activeElement).toBe(screen.getByRole("heading", {name: fixtureChallenge.Snapshot.name}));
    });

});


it("keeps attachment downloads in a filename button without an exposed route", () => {
    renderModal("participant");
    expect(screen.getByRole("button", {name: new RegExp(fixtureChallenge.Files![0].Name)})).toBeTruthy();
    expect(document.querySelector('a[download]')).toBeNull();
});

it.each([{lab:false,available:true,connected:false},{lab:true,available:false,connected:false},{lab:true,available:true,connected:true},{lab:true,available:true,connected:false}])("shows and opens VPN only for a lab with available disconnected VPN %o", ({lab,available,connected}) => {
    vpn.available=available;vpn.connected=connected;
    render(<QueryClientProvider client={readyClient()}><ChallengeModal challenge={{...fixtureChallenge,Infrastructure:lab}} eventID="e" mode="participant" teamMode finished={false} showDifficulty showHints={false} onClose={()=>{}} onAccepted={()=>{}}/></QueryClientProvider>);
    const prompt=screen.queryByRole("button",{name:"Відкрити VPN"});
    expect(!!prompt).toBe(lab&&available&&!connected);
    expect(!!screen.queryByLabelText("Стенд")).toBe(lab);
    if(prompt){fireEvent.click(prompt); expect(vpn.openVpn).toHaveBeenCalledOnce();}
});
it("solves tab keeps the task flag form out of the visible panel", () => {
    const client = new QueryClient(); client.setQueryData(["event-challenge-lab", "participant", "e", fixtureChallenge.EventChallengeID], runtimeFixture);
    render(<QueryClientProvider client={client}><ChallengeModal challenge={{...fixtureChallenge,SolvedAt:null}} eventID="e" mode="participant" teamMode finished={false} showDifficulty showHints={false} onClose={()=>{}} onAccepted={()=>{}}/></QueryClientProvider>);
    expect(screen.getByRole("textbox",{name:"Відповідь"})).toBeTruthy();
    fireEvent.click(screen.getByRole("tab",{name:/^Розвʼязали/}));
    expect(screen.queryByRole("textbox",{name:"Відповідь"})).toBeNull();
});

it("keeps the answer at the foot of the scrolling task, with the hints after it", () => {
    const client = new QueryClient(); client.setQueryData(["event-challenge-lab", "participant", "e", fixtureChallenge.EventChallengeID], runtimeFixture);
    render(<QueryClientProvider client={client}><ChallengeModal challenge={{...fixtureChallenge,SolvedAt:null}} eventID="e" mode="participant" teamMode finished={false} showDifficulty showHints onClose={()=>{}} onAccepted={()=>{}}/></QueryClientProvider>);
    const form=document.querySelector("form.ib-cmodal__flag")!;
    expect(form.classList.contains("is-sticky")).toBe(true);
    expect(form.parentElement?.classList.contains("ib-cmodal__body")).toBe(true);
    const css=readFileSync(resolve(process.cwd(),"src/styles/challenge-modal.css"),"utf8");
    expect(css).toMatch(/max-height:calc\(100dvh - 112px\)/);
    expect(css).toMatch(/\.ib-cmodal__body\{[^}]*overflow:auto/);
    expect(css).toMatch(/\.ib-cmodal__flag\.is-sticky\{position:sticky/);
});

describe("a solved task with a bonus for the first solves", () => {
    it.each([[20, 1], [0, 0]])("explains a bonus of %s", (bonus, lines) => {
        render(<QueryClientProvider client={readyClient()}>
            <ChallengeModal challenge={{...fixtureChallenge, SolvedAt: "2026-10-01T10:00:00Z", AwardedPoints: 220, FirstSolveBonus: bonus}} eventID="e" mode="participant" teamMode finished={false} showDifficulty showHints hintChargeMode="reward" onClose={() => {}} onAccepted={() => {}} />
        </QueryClientProvider>);
        expect(screen.queryAllByText("З них бонус за перші розвʼязання: +20")).toHaveLength(lines);
    });
});

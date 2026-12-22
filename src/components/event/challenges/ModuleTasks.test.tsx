// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {challengeSchema, ParticipantChallengeError, type OwnChallenge} from "@/api/participantChallenges";
import {fixtureChallenge} from "./fixtures/challengeFixture";
import {choiceInput, lastAnswerText, noChoice, pairItem} from "./answerChoice";
import {playedShare} from "./theoryRead";
import {embedSrc} from "./embed";
import {solvedCount} from "./challengeBoardModel";

const api = vi.hoisted(() => ({submit: vi.fn(), read: vi.fn()}));
vi.mock("@/api/clientAuth", () => ({getCurrentUser: async () => ({ID: "u1"}), getParticipation: async () => null}));
vi.mock("@/components/event/ParticipantPreview", () => ({useParticipantPreview: () => ({active: false, config: null})}));
vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => ({available: false, openVpn: () => {}})}));
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
vi.mock("@/api/taskOpenedBeacon", () => ({reportTaskOpened: () => {}}));
vi.mock("@/api/participantChallenges", async importOriginal => ({
    ...await importOriginal<typeof import("@/api/participantChallenges")>(),
    submitChallenge: (...args: unknown[]) => api.submit(...args),
    markTheoryRead: (...args: unknown[]) => api.read(...args),
}));

const {ChallengeModal} = await import("./ChallengeModal");
const {ChallengeTile} = await import("./ChallengeTile");

// Every watched node, so a test can say what came into view.
let watched: Array<() => void> = [];
beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
    Element.prototype.scrollIntoView = () => {};
    vi.stubGlobal("IntersectionObserver", class {
        constructor(private readonly callback: (entries: Array<{isIntersecting: boolean}>) => void) {}
        observe() { watched.push(() => this.callback([{isIntersecting: true}])); }
        disconnect() {}
    });
});
afterEach(() => {cleanup(); watched = []; api.submit.mockReset(); api.read.mockReset();});

const item = (id: string, text: string) => ({id, text});
const base: OwnChallenge = {...fixtureChallenge, SolvedAt: null, Infrastructure: false, Lab: null, Points: 100, AttemptsLeft: null, Hints: [], Files: []};
const task = (answer: object, extra: object = {}) => challengeSchema.parse({...base, ...extra, Snapshot: {...base.Snapshot, description: null, attachments: [], answer: {type: "text", input_hint: "", reviewed: false, accept_automatically: false, ...answer}}});
const options = [item("a", "Порт 22"), item("b", "Порт 80"), item("c", "Порт 443")];

function open(challenge: OwnChallenge) {
    render(<QueryClientProvider client={new QueryClient()}>
        <ChallengeModal challenge={challenge} eventID="e" mode="participant" teamMode finished={false} showDifficulty showHints hintChargeMode="reward" onClose={() => {}} onAccepted={() => {}} />
    </QueryClientProvider>);
}
const send = () => act(async () => {fireEvent.click(screen.getByRole("button", {name: "Надіслати"}));});

describe("choice answers", () => {
    it("builds the answer only when it is complete", () => {
        const match = {type: "match" as const, input_hint: "", reviewed: false, accept_automatically: false, left: [item("l1", "SSH"), item("l2", "HTTP")], right: [item("r1", "22"), item("r2", "80")]};
        expect(choiceInput(match, {options: [], matches: {l1: "r1"}})).toBeNull();
        expect(choiceInput(match, {options: [], matches: {l2: "r2", l1: "r1"}})).toEqual({Matches: [{Left: "l1", Right: "r1"}, {Left: "l2", Right: "r2"}]});
        expect(choiceInput({...match, type: "one", options}, noChoice)).toBeNull();
        expect(pairItem({l1: "r1"}, "l2", "r1")).toEqual({matches: {l2: "r1"}, from: "l1"});
        expect(lastAnswerText(match, JSON.stringify({matches: [{left: "l1", right: "r2"}]}))).toBe("SSH — 80");
        expect(lastAnswerText({...match, type: "many", options}, JSON.stringify({options: ["a", "c"]}))).toBe("Порт 22\nПорт 443");
        expect(lastAnswerText({...match, type: "one", options}, "Порт 80")).toBe("Порт 80");
    });

    it("sends the one marked option and says the attempts left, never the right one", async () => {
        api.submit.mockResolvedValue({Correct: false, FirstSolve: false, Lab: null});
        open(task({type: "one", options}, {MaxAttempts: 3, AttemptsLeft: 1}));
        expect(screen.getByText("Залишилась 1 спроба")).toBeTruthy();
        await send();
        expect(screen.getByText("Оберіть варіант")).toBeTruthy();
        expect(api.submit).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("radio", {name: "Порт 22"}));
        fireEvent.click(screen.getByRole("radio", {name: "Порт 80"}));
        await send();
        expect(api.submit.mock.calls[0][2]).toEqual({Options: ["b"]});
        expect((screen.getByRole("radio", {name: "Порт 80"}) as HTMLInputElement).checked).toBe(true);
        expect(document.querySelector("dialog .is-correct")).toBeNull();
    });

    it("asks to choose again when the options are not those of the task any more", async () => {
        api.submit.mockRejectedValue(new ParticipantChallengeError(400, 1942));
        open(task({type: "one", options}));
        fireEvent.click(screen.getByRole("radio", {name: "Порт 80"}));
        await send();
        expect(screen.getByText("Відповіді для вибору змінилися. Оберіть ще раз.")).toBeTruthy();
        expect((screen.getByRole("radio", {name: "Порт 80"}) as HTMLInputElement).checked).toBe(false);
    });

    it("sends every marked box", async () => {
        api.submit.mockResolvedValue({Correct: false, FirstSolve: false, Lab: null});
        open(task({type: "many", options}));
        fireEvent.click(screen.getByRole("checkbox", {name: "Порт 443"}));
        fireEvent.click(screen.getByRole("checkbox", {name: "Порт 22"}));
        await send();
        expect(api.submit.mock.calls[0][2]).toEqual({Options: ["c", "a"]});
    });

    it("pairs a matching table from the keyboard and moves a taken item", async () => {
        api.submit.mockResolvedValue({Correct: false, FirstSolve: false, Lab: null});
        open(task({type: "match", left: [item("l1", "SSH"), item("l2", "HTTP")], right: [item("r1", "22"), item("r2", "80")]}));
        const choose = async (row: string, option: string) => {
            fireEvent.keyDown(screen.getByRole("button", {name: `Відповідник для «${row}»`}), {key: "Enter"});
            const menu = await screen.findByRole("menu");
            await act(async () => {fireEvent.click(within(menu).getByRole("menuitemradio", {name: option}));});
            await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
        };
        expect(screen.getByRole("rowheader", {name: "SSH"})).toBeTruthy();
        await choose("SSH", "22");
        await choose("HTTP", "22 (вже обрано: SSH)");
        expect(screen.getByText("Відповідник забрано від «SSH»")).toBeTruthy();
        await choose("SSH", "80");
        await send();
        expect(api.submit.mock.calls[0][2]).toEqual({Matches: [{Left: "l1", Right: "r2"}, {Left: "l2", Right: "r1"}]});
    });
});

const theory = (content: object[], extra: object = {}) => challengeSchema.parse({...base, Points: 0, ...extra, Snapshot: {...base.Snapshot, description: null, attachments: [], kind: "theory", content}});
const embed = {type: "embed" as const, provider: "youtube" as const, video_id: "dQw4w9WgXcQ", title: "Розбір"};

describe("theory", () => {
    it("counts only what was played of a film", () => {
        expect(playedShare({length: 1, start: () => 90, end: () => 100}, 100)).toBe(0.1);
        expect(playedShare({length: 0, start: () => 0, end: () => 0}, NaN)).toBe(0);
    });

    it("builds the frame address from a well-formed id only", () => {
        expect(embedSrc(embed)).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
        // Vimeo is asked not to track the viewer.
        expect(embedSrc({...embed, provider: "vimeo", video_id: "1084537"})).toBe("https://player.vimeo.com/video/1084537?dnt=1");
        expect(embedSrc({...embed, video_id: "../x?y"})).toBeNull();
    });

    it("asks nothing of the provider before the click", () => {
        open(theory([embed]));
        expect(document.querySelector("iframe")).toBeNull();
        expect(screen.queryByRole("button", {name: "Надіслати"})).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Показати відео"}));
        expect(document.querySelector("iframe")?.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin allow-presentation");
    });

    const see = () => act(async () => {watched.forEach(seen => seen());});
    const file = "33333333-3333-4333-8333-333333333333";

    it("watches nothing until every picture has loaded or failed", async () => {
        api.read.mockResolvedValue(undefined);
        open(theory([{type: "image", file_id: file, alt: "Схема"}, {type: "image", file_id: file, alt: "Друга"}, {type: "file", file_id: file, name: "access.log"}]));
        await see();
        expect(api.read).not.toHaveBeenCalled();
        fireEvent.load(screen.getByRole("img", {name: "Схема"}));
        await see();
        expect(api.read).not.toHaveBeenCalled();
        fireEvent.error(screen.getByRole("img", {name: "Друга"}));
        await see();
        expect(api.read).toHaveBeenCalledTimes(1);
    });

    it("counts a provider's video when it is opened, not when it is scrolled past", async () => {
        api.read.mockResolvedValue(undefined);
        open(theory([embed]));
        await see();
        expect(api.read).not.toHaveBeenCalled();
        await act(async () => {fireEvent.click(screen.getByRole("button", {name: "Показати відео"}));});
        expect(api.read).toHaveBeenCalledTimes(1);
    });

    it("counts what cannot be played by scrolling to it", async () => {
        api.read.mockResolvedValue(undefined);
        open(theory([{...embed, video_id: "bad"}, {type: "video", file_id: file, title: "Фільм"}]));
        await see();
        expect(api.read).not.toHaveBeenCalled();
        await act(async () => {fireEvent.error(document.querySelector("video")!);});
        expect(screen.getAllByText("Відео недоступне")).toHaveLength(2);
        await see();
        expect(api.read).toHaveBeenCalledTimes(1);
    });

    it("is marked read once, after every block and 80 % of a film", async () => {
        api.read.mockResolvedValue(undefined);
        open(theory([embed, {type: "video", file_id: "33333333-3333-4333-8333-333333333333", title: "Фільм"}]));
        await act(async () => {fireEvent.click(screen.getByRole("button", {name: "Показати відео"}));});
        expect(api.read).not.toHaveBeenCalled();
        const video = document.querySelector("video")!;
        const play = async (seconds: number) => {
            Object.defineProperty(video, "duration", {configurable: true, value: 100});
            Object.defineProperty(video, "played", {configurable: true, value: {length: 1, start: () => 0, end: () => seconds}});
            await act(async () => {fireEvent.timeUpdate(video);});
        };
        await play(50);
        expect(api.read).not.toHaveBeenCalled();
        await play(80);
        await play(90);
        expect(api.read).toHaveBeenCalledTimes(1);
        expect(await screen.findByText("Пройдено")).toBeTruthy();
    });

    it("has no points and is not counted among solved tasks", () => {
        const read = theory([embed], {Read: true, EventChallengeID: "33333333-3333-4333-8333-000000000001"});
        const {container} = render(<ChallengeTile challenge={read} onOpen={() => {}} />);
        expect(container.querySelector(".ib-tile__pts")?.textContent).toBe("");
        expect(screen.getByRole("button", {name: /Теорія/})).toBeTruthy();
        expect(solvedCount([read])).toBe("0 / 0");
    });
});

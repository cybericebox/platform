// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import type {OwnChallenge} from "@/api/participantChallenges";

const unlock = vi.fn();
vi.mock("@/api/participantChallenges", async importOriginal => ({...await importOriginal<typeof import("@/api/participantChallenges")>(), unlockChallengeHint: (...args: unknown[]) => unlock(...args)}));
vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => ({available: false, openVpn: () => {}})}));

const {HintsBlock} = await import("./ChallengeModal");

// jsdom has no top-layer dialog.
beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(() => { cleanup(); unlock.mockReset(); });

const challenge = {
    EventChallengeID: "c1", HintCostTotal: 0,
    Hints: [
        {ID: "h1", Level: "nudge", Cost: 0, Unlocked: true, Content: "Дивіться у заголовки", UnlockedAt: "2026-09-29T09:12:00Z", UnlockedByName: "Андрій"},
        {ID: "h2", Level: "steps", Cost: 50, Unlocked: false, Content: null, UnlockedAt: null, UnlockedByName: ""},
        {ID: "h3", Level: "direction", Cost: 0, Unlocked: false, Content: null, UnlockedAt: null, UnlockedByName: ""},
    ],
} as unknown as OwnChallenge;

// The free hint is offered once nothing shut stands before it.
const free = {...challenge, Hints: [challenge.Hints[0], challenge.Hints[2]]} as OwnChallenge;

describe("HintsBlock", () => {
    it("shows unlocked texts with who opened them", () => {
        render(<HintsBlock challenge={challenge} eventID="e" moderators={false} chargeMode="reward" onUnlocked={() => {}} />);
        expect(screen.getByText("Дивіться у заголовки")).toBeTruthy();
        expect(screen.getByText(/Відкрито: Андрій/)).toBeTruthy();
        expect(screen.getByRole("button", {name: "Підказка 2 · −50 балів"})).toBeTruthy();
        // One at a time: the third is offered when the second is open.
        expect(screen.queryByRole("button", {name: "Підказка 3 · безкоштовно"})).toBeNull();
        expect(screen.queryByText(/Покроково/)).toBeNull();
        expect(screen.getAllByRole("button")).toHaveLength(2);
    });

    it("folds an opened hint under its own line", () => {
        render(<HintsBlock challenge={challenge} eventID="e" moderators={false} chargeMode="reward" onUnlocked={() => {}} />);
        const line = screen.getByRole("button", {name: "Підказка 1"});
        expect(line.getAttribute("aria-expanded")).toBe("true");
        fireEvent.click(line);
        expect(line.getAttribute("aria-expanded")).toBe("false");
        expect(screen.queryByText("Дивіться у заголовки")).toBeNull();
    });

    it("names who opened a hint as soon as the board brings it", async () => {
        unlock.mockResolvedValue({...free.Hints[1], Unlocked: true, Content: "Крок", UnlockedByName: "", UnlockedAt: null});
        const view = render(<HintsBlock challenge={free} eventID="e" moderators={false} chargeMode="reward" onUnlocked={() => {}} />);
        fireEvent.click(screen.getByRole("button", {name: /·/}));
        expect(await screen.findByText("Крок")).toBeTruthy();
        const read = {...free, Hints: [free.Hints[0], {...free.Hints[1], Unlocked: true, Content: "Крок", UnlockedByName: "Марія", UnlockedAt: "2026-09-29T10:00:00Z"}]} as OwnChallenge;
        view.rerender(<HintsBlock challenge={read} eventID="e" moderators={false} chargeMode="reward" onUnlocked={() => {}} />);
        expect(screen.getByText(/Відкрито: Марія/)).toBeTruthy();
    });

    it("offers nothing to buy when no answer can be sent", () => {
        render(<HintsBlock challenge={challenge} eventID="e" moderators={false} chargeMode="reward" spent onUnlocked={() => {}} />);
        expect(screen.getByText("Дивіться у заголовки")).toBeTruthy();
        expect(screen.queryByRole("button", {name: /·/})).toBeNull();
    });

    it("confirms a paid hint with the mode effect before unlocking", async () => {
        unlock.mockResolvedValue({Unlocked: true});
        const onUnlocked = vi.fn();
        render(<HintsBlock challenge={challenge} eventID="e" moderators={false} teamMode chargeMode="balance" onUnlocked={onUnlocked} />);
        fireEvent.click(screen.getAllByRole("button", {name: /·/})[0]);
        expect(unlock).not.toHaveBeenCalled();
        expect(screen.getByText("Відкриття одразу спише 50 балів з рахунку команди.")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Відкрити"}));
        await waitFor(() => expect(onUnlocked).toHaveBeenCalled());
        expect(unlock).toHaveBeenCalledWith("e", "c1", "h2", 50);
    });

    it("asks again when the price has changed, having taken nothing", async () => {
        unlock.mockResolvedValue({ID: "h2", Level: "steps", Cost: 80, Unlocked: false, Content: null, UnlockedAt: null, UnlockedByName: ""});
        render(<HintsBlock challenge={challenge} eventID="e" moderators={false} teamMode chargeMode="balance" onUnlocked={() => {}} />);
        fireEvent.click(screen.getAllByRole("button", {name: /·/})[0]);
        fireEvent.click(screen.getByRole("button", {name: "Відкрити"}));
        await waitFor(() => expect(screen.getByText("Ціна підказки змінилася. Нічого не списано.")).toBeTruthy());
        expect(screen.getByText("Відкриття одразу спише 80 балів з рахунку команди.")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Відкрити"}));
        await waitFor(() => expect(unlock).toHaveBeenLastCalledWith("e", "c1", "h2", 80));
    });

    it("opens a free hint at once", async () => {
        unlock.mockResolvedValue({Unlocked: true});
        const onUnlocked = vi.fn();
        render(<HintsBlock challenge={free} eventID="e" moderators={false} chargeMode="reward" onUnlocked={onUnlocked} />);
        fireEvent.click(screen.getAllByRole("button", {name: /·/})[0]);
        await waitFor(() => expect(onUnlocked).toHaveBeenCalled());
        expect(unlock).toHaveBeenCalledWith("e", "c1", "h3", 0);
    });

    it("shows the error when the unlock fails", async () => {
        const {ParticipantChallengeError} = await import("@/api/participantChallenges");
        unlock.mockRejectedValue(new ParticipantChallengeError(409, 1933));
        render(<HintsBlock challenge={free} eventID="e" moderators={false} chargeMode="reward" onUnlocked={() => {}} />);
        fireEvent.click(screen.getAllByRole("button", {name: /·/})[0]);
        expect(await screen.findByRole("alert")).toBeTruthy();
        expect(screen.getByText("Підказки для цього завдання вимкнено")).toBeTruthy();
    });

    it("renders a rich-text hint formatted", () => {
        const content = JSON.stringify({root: {type: "root", children: [{type: "paragraph", children: [{type: "text", text: "curl -I", format: 16}]}]}});
        const rich = {...challenge, Hints: [{...challenge.Hints[0], Content: content}]} as OwnChallenge;
        const {container} = render(<HintsBlock challenge={rich} eventID="e" moderators={false} chargeMode="reward" onUnlocked={() => {}} />);
        expect(container.querySelector("code")?.textContent).toBe("curl -I");
        expect(screen.queryByText(content)).toBeNull();
    });

    it("never offers unlocking on the moderators board", () => {
        render(<HintsBlock challenge={challenge} eventID="e" moderators chargeMode="reward" onUnlocked={() => {}} />);
        expect(screen.queryByText("Дивіться у заголовки")).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Підказка 2 · −50 балів"}));
        expect(screen.getByText(/Підказка 2 · Покроково/)).toBeTruthy();
        expect(unlock).not.toHaveBeenCalled();
    });
});

it("newly opened hints show with the same rich formatting, placeholders and copy blocks as task descriptions", async () => {
    const doc={root:{type:"root",children:[{type:"heading",tag:"h3",children:[{type:"text",text:"Заголовок"}]},{type:"paragraph",children:[{type:"text",text:"Виділення",format:1}]},{type:"code",children:[{type:"text",text:"curl -I"}]},{type:"list",listType:"bullet",children:[{type:"listitem",children:[{type:"text",text:"Пункт"}]}]},{type:"copy-block",version:1,children:[{type:"variable",varName:"host"}]}]}};
    const fresh={...challenge,Hints:[{...challenge.Hints[2],Unlocked:false}]};
    unlock.mockResolvedValue({...fresh.Hints[0],Unlocked:true,Content:JSON.stringify(doc)});
    const {container}=render(<HintsBlock challenge={fresh} eventID="e" moderators={false} chargeMode="reward" variables={{host:"https://lab.test"}} onUnlocked={()=>{}}/>);
    fireEvent.click(screen.getByRole("button",{name: /·/}));
    expect(await screen.findByRole("heading",{name:"Заголовок"})).toBeTruthy();
    expect(container.querySelector("strong")?.textContent).toBe("Виділення");
    expect(container.querySelector("pre code")?.textContent).toBe("curl -I");
    expect(container.querySelector("ul ul li")?.textContent).toBe("Пункт");
    expect(container.querySelector("[data-copy-block] code")?.textContent).toBe("https://lab.test");
    // the offer gives way to the hint's own line and the text
    expect(screen.queryByRole("button",{name:/·/})).toBeNull();
    expect(screen.getByRole("button",{name:"Підказка",expanded:true})).toBeTruthy();
    expect(unlock).toHaveBeenCalledOnce();
});

it.each([true,false])("hint confirmation uses actual participation mode (team=%s)",teamMode=>{
 render(<HintsBlock challenge={challenge} eventID="e" moderators={false} teamMode={teamMode} chargeMode="balance" onUnlocked={()=>{}}/>);
 fireEvent.click(screen.getAllByRole("button",{name: /·/})[0]);
 expect(!!screen.queryByText("Підказку побачить уся команда.")).toBe(teamMode);
 expect(screen.getByText(teamMode?"Відкриття одразу спише 50 балів з рахунку команди.":"Відкриття одразу спише 50 балів з вашого рахунку.")).toBeTruthy();
});

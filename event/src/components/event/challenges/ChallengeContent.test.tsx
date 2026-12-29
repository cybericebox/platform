// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {ChallengeTile} from "./ChallengeTile";
import {runtimeFixture} from "@/test/labLifecycle";
import {fixtureChallenge, fixtureTiles, LONG_CODE_LINE, LONG_TITLE, LONG_URL, LONG_WORD} from "./fixtures/challengeFixture";

vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => ({available: true, openVpn: () => {}})}));
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
vi.mock("@/api/taskOpenedBeacon", () => ({reportTaskOpened: () => {}}));
vi.mock("@/api/participantChallenges", async importOriginal => ({...await importOriginal<typeof import("@/api/participantChallenges")>(), getOwnChallengeLab: () => new Promise(() => {})}));

const {ChallengeModal} = await import("./ChallengeModal");

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(cleanup);

function renderModal(moderators = false, challenge = fixtureChallenge) {
    const client = new QueryClient();
    client.setQueryData(["event-challenge-lab", moderators ? "moderators" : "participant", "e", fixtureChallenge.EventChallengeID], runtimeFixture);
    return render(<QueryClientProvider client={client}>
        <ChallengeModal challenge={challenge} eventID="e" mode={moderators ? "moderators" : "participant"} teamMode finished={false} showDifficulty showHints hintChargeMode="reward" onClose={() => {}} onAccepted={() => {}} />
    </QueryClientProvider>);
}
const css = (name: string) => readFileSync(resolve(process.cwd(), "src/styles", name), "utf8");

describe("challenge modal content", () => {
    it("renders every node type of the description", () => {
        const {container} = renderModal();
        const desc = container.querySelector(".ib-cmodal__desc")!;
        for (const tag of ["h1", "h2", "h3", "h4", "h5", "h6"]) expect(desc.querySelector(`.event-lexical__${tag}`), tag).toBeTruthy();
        for (const tag of ["strong", "em", "u", "s", "code.event-lexical__inline-code", "blockquote", "pre code", "ul ul ul", "ol ol"]) expect(desc.querySelector(tag), tag).toBeTruthy();
        expect(desc.querySelectorAll("li").length).toBeGreaterThanOrEqual(11);
        expect(desc.textContent).not.toMatch(/"type"|"root"|\{"|\*\*|##/);
        expect(desc.textContent).toContain("Після порожнього абзацу.");
        expect(desc.querySelectorAll("p.event-lexical__paragraph").length).toBeGreaterThanOrEqual(5);
        expect(desc.querySelector("p:empty, p > br:only-child")).toBeTruthy();
    });

    it("keeps code whitespace, tabs and long lines", () => {
        const {container} = renderModal();
        const pre = container.querySelector(".ib-cmodal__desc pre")!;
        expect(pre.textContent).toContain("\n\t  return");
        expect(pre.textContent).toContain(LONG_CODE_LINE);
        expect(container.querySelector(".ib-cmodal__desc")!.querySelectorAll("pre")).toHaveLength(2);
        const view = css("rich-text-view.css");
        expect(view).toMatch(/event-lexical__code\{[^}]*white-space:pre;/);
        expect(view).toMatch(/event-lexical__code\{[^}]*overflow-x:auto/);
    });

    it("links are safe", () => {
        const {container} = renderModal();
        const links = [...container.querySelector(".ib-cmodal__desc")!.querySelectorAll<HTMLAnchorElement>("a")];
        const external = links.filter(a => a.href.startsWith("https://"));
        expect(external.length).toBe(2);
        for (const a of external) { expect(a.target).toBe("_blank"); expect(a.rel).toBe("noopener noreferrer"); }
        const internal = links.find(a => a.getAttribute("href") === "/rules")!;
        expect(internal.getAttribute("target")).toBeNull();
        expect(links.some(a => a.getAttribute("href")?.startsWith("javascript"))).toBe(false);
        expect(container.querySelector(".ib-cmodal__desc")!.textContent).toContain("небезпечне");
        expect(LONG_URL.length).toBeGreaterThan(200);
    });

    it("renders hints of every level formatted (and old plain text)", () => {
        const {container} = renderModal(true);
        const items = container.querySelectorAll(".event-cmodal__hints > li");
        items.forEach(li => fireEvent.click(li.querySelector("button")!));
        expect(items).toHaveLength(4);
        for (const li of [...items].slice(0, 3)) {
            expect(li.querySelector("strong")).toBeTruthy();
            expect(li.querySelector("code.event-lexical__inline-code")).toBeTruthy();
            expect(li.querySelector("ul ol")).toBeTruthy();
            expect(li.querySelector("blockquote")).toBeTruthy();
            expect(li.querySelector("pre")!.textContent).toBe(LONG_CODE_LINE);
            expect(li.textContent).not.toContain('"root"');
        }
        expect(items[3].textContent).toContain("Старий текстовий");
        expect(container.querySelector(".event-cmodal__hint-text")).toBeTruthy();
        // the organizers read a hint on demand
        expect(items[0].querySelector("button")!.getAttribute("aria-expanded")).toBe("true");
    });

    it("shows the badges without breaking the header", () => {
        const {container} = renderModal();
        const meta = container.querySelector(".ib-cmodal__meta")!;
        // plain grey words, no chips: the points and the difficulty
        expect(meta.querySelector(".ib-tag")).toBeNull();
        expect(meta.children.length).toBeGreaterThanOrEqual(2);
        // the stand column says it has machines: no tag for it
        expect(meta.querySelector(".event-cmodal__lab-tag")).toBeNull();
        expect(container.querySelector(".ib-cmodal__title")!.textContent).toBe(LONG_TITLE);
        expect(meta.querySelector(".ib-cmodal__cat")).toBeNull();
        const modal = css("challenge-modal.css");
        expect(modal).toMatch(/\.ib-cmodal__meta\{[^}]*flex-wrap:wrap/);
        expect(modal).toMatch(/\.ib-cmodal__title\{[^}]*overflow-wrap:anywhere/);
    });

    it("omits task update metadata from the task header", () => {
        const legacyTask = {...fixtureChallenge, ContentUpdatedAt: "2026-10-20T14:00:00Z"};
        const {container} = renderModal(false, legacyTask);
        expect(container.querySelector(".ib-cmodal__meta")?.textContent).not.toContain("Оновлено");
    });
});

describe("challenge tiles", () => {
    it("omits the task update marker from its accessible name", () => {
        const legacyTask = {...fixtureChallenge, ContentUpdatedAt: "2026-10-20T14:00:00Z"};
        const {container} = render(<ChallengeTile challenge={legacyTask} onOpen={() => {}} />);
        expect(container.querySelector("button")?.getAttribute("aria-label")).not.toContain("оновлено");
    });
    it("wraps long names and keeps the full name accessible", () => {
        const {container} = render(<div className="ib-tiles">{fixtureTiles.map(challenge => <ChallengeTile key={challenge.EventChallengeID} challenge={challenge} onOpen={() => {}} />)}</div>);
        expect(container.querySelectorAll(".ib-tile")).toHaveLength(24);
        expect(container.querySelector(`[aria-label^="${LONG_WORD}"]`)).toBeTruthy();
        expect(container.querySelectorAll(".ib-tile.is-locked").length).toBeGreaterThan(0);
        const tile = css("challenge-tile.css");
        expect(tile).toMatch(/\.ib-tile__name\{[^}]*-webkit-line-clamp:2[^}]*overflow-wrap:anywhere/);
        expect(tile).toContain(".ib-tiles{display:grid;grid-template-columns:minmax(0,1fr)");
    });
    it("a state under the page header fills the page and centers, not just the top-left corner", () => {
        const page = css("event-participant.css");
        expect(page).toMatch(/\.event-page-content>\.event-challenges\{[^}]*flex:1 0 auto[^}]*width:100%/);
        expect(page).toMatch(/\.event-challenges>\.event-block-state\{[^}]*align-self:stretch[^}]*width:100%/);
    });
    it("category headers truncate with a tooltip", () => {
        const board = css("challenge-board.css");
        expect(board).toMatch(/\.ib-board__cat h3\{[^}]*text-overflow:ellipsis/);
    });
});

describe("rich text view css", () => {
    it("has no accent border on quotes", () => {
        for (const file of ["rich-text-view.css", "event-page-builder.css", "event-manage.css"]) {
            const quote = css(file).split("\n").filter(line => line.includes(".event-lexical__quote{"));
            for (const line of quote) expect(line).not.toMatch(/border-left|box-shadow/);
        }
    });
});

it("keeps task card sizing consistent and layers dropdown portals above sticky cards", () => {
    expect(css("event-participant.css")).toContain("repeat(auto-fill,minmax(190px,1fr))");
    expect(css("select.css")).toMatch(/\.event-select__menu\{z-index:80/);
});

it("names the task, shows its points and no difficulty", () => {
    const {container, rerender} = render(<ChallengeTile challenge={{...fixtureChallenge, SolvedAt: null}} onOpen={() => {}}/>);
    expect(container.querySelector(".ib-tile__pts")?.textContent).toBe("1250");
    expect(container.querySelector("button")?.getAttribute("aria-label")).toContain("балів");
    expect(container.textContent).not.toContain("Складний");
    rerender(<ChallengeTile challenge={{...fixtureChallenge, SolvedAt: "2026-10-01T10:00:00Z", SolvedBy: {UserID: "u", Name: "Марія"}}} team onOpen={() => {}}/>);
    // Who solved it is a tab of the task window: the tile only marks it and counts.
    expect(container.textContent).not.toContain("Марія");
    expect(container.querySelector(".ib-tile__mark.is-ok")).toBeTruthy();
});

it.each(["available", "solved", "closed"] as const)("marks the state of a tile (%s)", state => {
    const challenge = {...fixtureChallenge, SolvedAt: state === "solved" ? "2026-10-01T10:00:00Z" : null, Closed: state === "closed", Locked: false, Snapshot: {...fixtureChallenge.Snapshot, name: LONG_WORD}};
    const view = render(<ChallengeTile challenge={challenge} onOpen={() => {}}/>);
    const tile = view.container.querySelector(".ib-tile")!;
    expect(tile.querySelector(".ib-tile__name")?.textContent).toBe(LONG_WORD);
    expect(tile.hasAttribute("title")).toBe(false);
    expect(tile.classList.contains("is-solved")).toBe(state === "solved");
    expect(tile.classList.contains("is-closed")).toBe(state === "closed");
    fireEvent.focus(tile);
    expect(document.querySelector(".ib-tooltip")?.textContent).toBe(state === "closed" ? `${LONG_WORD}. закрито` : LONG_WORD);
    expect(!!view.container.querySelector(".lucide-lock")).toBe(state === "closed");
});
it("centers the event loader over the entire card while keeping locked semantics", () => {
    const {container}=render(<ChallengeTile challenge={{...fixtureChallenge,SolvedAt:null,Locked:true,LockedBusy:true}} onOpen={()=>{}}/>);
    const tile=container.querySelector(".ib-tile")!;
    expect(tile.getAttribute("aria-busy")).toBe("true"); expect(tile.getAttribute("aria-disabled")).toBe("true");
    expect(tile.classList.contains("is-closed")).toBe(false);
    expect(tile.querySelector(".ib-tile__loading img")).toBeTruthy();
    expect(css("challenge-tile.css")).toMatch(/\.ib-tile__loading\{[^}]*position:absolute[^}]*inset:0[^}]*place-items:center/);
});

it("keeps the full long-word title tooltip within the phone viewport", () => {
    const previous = window.innerWidth; window.innerWidth = 390;
    const rect = vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        return this.classList.contains("ib-tooltip")
            ? {left:0,right:280,top:0,bottom:60,width:280,height:60,x:0,y:0,toJSON:()=>({})}
            : {left:17,right:192,top:100,bottom:188,width:175,height:88,x:17,y:100,toJSON:()=>({})};
    });
    try {
        const {container}=render(<ChallengeTile challenge={{...fixtureChallenge,Infrastructure:false,Snapshot:{...fixtureChallenge.Snapshot,name:LONG_WORD}}} onOpen={()=>{}}/>);
        fireEvent.focus(container.querySelector("button")!);
        const bubble=document.querySelector<HTMLElement>(".ib-tooltip")!;
        // Drawn over the page, inside the window on both sides, and the word breaks within it.
        expect(container.contains(bubble)).toBe(false);
        expect(bubble.style.left).toBe("148px");
        expect(bubble.textContent).toBe(LONG_WORD);
        expect(bubble.className).toContain("[overflow-wrap:anywhere]");
        expect(bubble.className).not.toContain("whitespace-nowrap");
    } finally {rect.mockRestore(); window.innerWidth=previous;}
});

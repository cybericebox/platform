// @vitest-environment jsdom
import {afterEach, describe, expect, it} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {TheoryContent} from "./TheoryContent";

const blocks = [{type: "embed" as const, provider: "youtube" as const, video_id: "dQw4w9WgXcQ", title: "Вступ"}];
const mount = () => render(<TheoryContent blocks={blocks} mediaUrl={id => id} fileUrl={id => id} />);

afterEach(() => {cleanup(); document.documentElement.removeAttribute("data-cfg-privacy-url");});

describe("an external video of a theory task", () => {
    it("says what the provider gets before anything is asked from it, with the privacy policy when one is set", () => {
        document.documentElement.setAttribute("data-cfg-privacy-url", "https://example.test/privacy");
        const {container} = mount();
        expect(screen.getByText("YouTube отримає вашу IP-адресу й може зберегти файли cookie")).toBeTruthy();
        const link = screen.getByRole("link", {name: "Політика конфіденційності"});
        expect(link.getAttribute("href")).toBe("https://example.test/privacy");
        expect(link.getAttribute("target")).toBe("_blank");
        expect(container.querySelector("iframe")).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Показати відео"}));
        expect(container.querySelector("iframe")).toBeTruthy();
    });

    it("keeps the title in sight once the player is open, and lets it open the video at the provider", () => {
        const {container} = mount();
        fireEvent.click(screen.getByRole("button", {name: "Показати відео"}));
        expect(screen.getByText("Вступ")).toBeTruthy();
        expect(container.querySelector("iframe")?.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox");
    });

    it("writes the title of an uploaded film under it", () => {
        render(<TheoryContent blocks={[{type: "video", file_id: "f1", title: "Розбір"}]} mediaUrl={id => id} fileUrl={id => id} />);
        expect(screen.getByText("Розбір")).toBeTruthy();
    });

    it("has no link while the installation gives no address", () => {
        document.documentElement.setAttribute("data-cfg-privacy-url", "");
        mount();
        expect(screen.queryByRole("link")).toBeNull();
    });
});

describe("the words and the files of a picture or a film", () => {
    const film = {type: "video" as const, file_id: "film", title: "Розбір", caption: "Дивіться уважно", poster: {file_id: "cover"}, subtitles: {file_id: "words"}};
    const show = (content: Parameters<typeof TheoryContent>[0]["blocks"], sizes?: ReadonlyMap<string, number>) =>
        render(<TheoryContent blocks={content} mediaUrl={id => "/media/" + id} fileUrl={id => "/files/" + id} sizes={sizes} />);

    it("draws the caption under its picture, and no figure for a picture without one", () => {
        const {container} = show([{type: "image", file_id: "a", alt: "A", caption: "Мережа"}, {type: "image", file_id: "b", alt: "B"}]);
        expect(container.querySelectorAll("figure")).toHaveLength(1);
        expect(container.querySelector("figure figcaption")?.textContent).toBe("Мережа");
        expect(container.querySelector("figure img")?.getAttribute("alt")).toBe("A");
    });

    it("gives a film its cover and subtitles from the API, asked for with the session", () => {
        const {container} = show([film]);
        const video = container.querySelector("video")!;
        expect(video.getAttribute("poster")).toBe("/media/cover");
        expect(video.getAttribute("crossorigin")).toBe("use-credentials");
        const track = video.querySelector("track")!;
        expect([track.getAttribute("src"), track.getAttribute("kind"), track.getAttribute("label")]).toEqual(["/media/words", "captions", "Субтитри"]);
        expect(screen.getByText("Дивіться уважно")).toBeTruthy();
    });

    it("leaves a film without subtitles as it was, not asked for across origins", () => {
        const {container} = show([{type: "video", file_id: "film", title: ""}]);
        const video = container.querySelector("video")!;
        expect(video.hasAttribute("crossorigin")).toBe(false);
        expect(video.querySelector("track")).toBeNull();
        expect(container.querySelector("figure")).toBeNull();
    });

    it("shows the cover of a provider's video before anything is asked from the provider", () => {
        const {container} = show([{type: "embed", provider: "vimeo", video_id: "123456789", title: "Лекція", poster: {file_id: "cover"}}]);
        expect(container.querySelector("img.event-theory__poster")?.getAttribute("src")).toBe("/media/cover");
        expect(container.querySelector("iframe")).toBeNull();
    });

    it("names the size of a file and the icon's action", () => {
        show([{type: "file", file_id: "z", name: "dump.pcap"}], new Map([["z", 4096]]));
        const row = screen.getByRole("button", {name: "Завантажити «dump.pcap»"});
        expect(row.textContent).toContain("4");
        fireEvent.focus(row);
        expect(screen.getByText("Завантажити")).toBeTruthy();
    });
});

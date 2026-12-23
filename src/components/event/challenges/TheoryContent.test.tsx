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

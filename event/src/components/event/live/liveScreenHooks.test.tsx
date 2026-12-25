// @vitest-environment jsdom
import {renderToString} from "react-dom/server";
import {describe, expect, it} from "vitest";
import {act, render} from "@testing-library/react";
import {useFullscreen} from "./liveScreenHooks";

function Probe() {
    return <p>{useFullscreen().supported ? "yes" : "no"}</p>;
}

describe("useFullscreen", () => {
    it("is unsupported in the server render and supported in the browser after it", async () => {
        Object.defineProperty(document, "fullscreenEnabled", {value: true, configurable: true});
        // The server render never knows: the same HTML as without the API, so hydration matches.
        expect(renderToString(<Probe />)).toContain("no");
        const view = render(<Probe />);
        await act(async () => undefined);
        expect(view.container.textContent).toBe("yes");
    });
});

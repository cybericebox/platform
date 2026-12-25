// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {imageIsOpaque} from "./imageOpacity";

afterEach(() => vi.unstubAllGlobals());

// jsdom has no canvas: the decoder and the pixels are stubbed.
function stubPixels(alphas: number[]) {
    const data = new Uint8ClampedArray(alphas.flatMap(alpha => [10, 20, 30, alpha]));
    vi.stubGlobal("createImageBitmap", async () => ({width: 2, height: 2, close() {}}));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({drawImage() {}, getImageData: () => ({data})} as unknown as CanvasRenderingContext2D);
}

describe("imageIsOpaque", () => {
    it("is opaque when no pixel is transparent", async () => {
        stubPixels([255, 255, 255, 255]);
        expect(await imageIsOpaque(new Blob(["x"], {type: "image/png"}))).toBe(true);
    });
    it("is not opaque with a transparent or half transparent pixel", async () => {
        stubPixels([255, 0, 255, 255]);
        expect(await imageIsOpaque(new Blob(["x"], {type: "image/png"}))).toBe(false);
        stubPixels([255, 128, 255, 255]);
        expect(await imageIsOpaque(new Blob(["x"], {type: "image/webp"}))).toBe(false);
    });
    it("takes a jpeg as opaque and a file it cannot decode as not opaque", async () => {
        expect(await imageIsOpaque(new Blob(["x"], {type: "image/jpeg"}))).toBe(true);
        vi.stubGlobal("createImageBitmap", async () => {throw new Error("bad");});
        expect(await imageIsOpaque(new Blob(["x"], {type: "image/png"}))).toBe(false);
    });
});

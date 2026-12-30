// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, renderHook} from "@testing-library/react";
import {useBrandDraft} from "./BrandDraftField";
import * as manage from "@/api/manage";
import {t as translate} from "@/i18n/t";

const eventID = "01900000-0000-7000-8000-000000000001";
const fileID = "01900000-0000-7000-8000-000000000002";
const maxBytes = 512 << 10;
afterEach(() => {cleanup(); vi.unstubAllGlobals();});

describe("favicon draft", () => {
    it("keeps a successful upload in preview until appearance save publishes it", async () => {
        const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nYQAAAAASUVORK5CYII="), char => char.charCodeAt(0));
        const file = new File([png], "favicon.png", {type: "image/png"});
        const upload = vi.fn(async (url: string, init: RequestInit) => {
            expect(url).toBe(`https://api.example.test/api/events/${eventID}/manage/brand-drafts/favicon`);
            expect(init.credentials).toBe("include");
            expect((init.body as FormData).get("file")).toBe(file);
            return new Response(JSON.stringify({Data: {FileID: fileID}}), {status: 200});
        });
        // The upload reports its progress, so it goes over XMLHttpRequest.
        vi.stubGlobal("XMLHttpRequest", class {
            upload = {}; status = 0; responseText = ""; withCredentials = false; url = "";
            onload = () => {}; onerror = () => {};
            open(_method: string, url: string) {this.url = url;}
            getAllResponseHeaders() {return "";}
            send(body: FormData) {
                void upload(this.url, {credentials: this.withCredentials ? "include" : "omit", body}).then(async response => {this.status = response.status; this.responseText = await response.text(); this.onload();});
            }
        });
        const OriginalURL = URL;
        vi.stubGlobal("URL", class extends OriginalURL {
            static createObjectURL() {return "blob:uploaded-favicon";}
            static revokeObjectURL() {}
        });
        const {result} = renderHook(() => useBrandDraft(eventID, "favicon", "", maxBytes));
        await act(async () => {expect(await result.current.select(file)).toBe(true);});
        expect(result.current.change).toEqual({Action: "replace", FileID: fileID});
        expect(result.current.source).toBe("blob:uploaded-favicon");
        expect(result.current.dirty).toBe(true);
        expect(result.current.uploading).toBe(false);
        const savedURL = `https://api.example.test/api/events/${eventID}/favicon/${fileID}`;
        act(() => result.current.saved(savedURL));
        expect(result.current.source).toBe(savedURL);
        expect(result.current.change).toEqual({Action: "keep"});
        expect(result.current.dirty).toBe(false);
    });

    it.each([
        ["empty PNG", new File([], "icon.png", {type: "image/png"})],
        ["oversize PNG", new File([new Uint8Array(maxBytes + 1)], "icon.png", {type: "image/png"})],
        ["different MIME type", new File(["image"], "icon.png", {type: "image/jpeg"})],
    ])("rejects %s before upload", async (_name, file) => {
        const upload = vi.fn();
        vi.stubGlobal("fetch", upload);
        const {result} = renderHook(() => useBrandDraft(eventID, "favicon", "/current-icon.png", maxBytes));
        await act(async () => {expect(await result.current.select(file)).toBe(false);});
        expect(upload).not.toHaveBeenCalled();
        expect(result.current.source).toBe("/current-icon.png");
        expect(result.current.change).toEqual({Action: "keep"});
        expect(result.current.error).toBeTruthy();
    });

    it("shows no image for a current address that is not a site path or a web address", () => {
        for (const url of ["javascript:alert(1)", "data:image/svg+xml,<svg/>", "//evil.example/x.png"]) {
            const {result} = renderHook(() => useBrandDraft(eventID, "favicon", url, maxBytes));
            expect(result.current.source, url).toBe("");
        }
    });
});

describe("a refused upload", () => {
    it.each([
        ["a type the server does not take", new manage.ManageApiError(400), "manage.appearance.brand.onlyImage"],
        ["a file the server finds too big", new manage.ManageApiError(413), "manage.appearance.brand.tooBig"],
        ["a failed server", new manage.ManageApiError(500), "manage.appearance.brand.uploadFailed"],
        ["a failed network", new TypeError("Failed to fetch"), "manage.appearance.brand.uploadFailed"],
    ] as const)("says why at the field: %s", async (_name, error, key) => {
        vi.spyOn(manage, "uploadManageBrandDraft").mockRejectedValueOnce(error);
        const {result} = renderHook(() => useBrandDraft(eventID, "logo", "", maxBytes));
        await act(async () => {await result.current.select(new File(["image"], "logo.png", {type: "image/png"}));});
        expect(result.current.error).toBe(translate(key, {size: "512 КБ"}));
    });
});

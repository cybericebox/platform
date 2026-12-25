// @vitest-environment jsdom
// Conveniences are written only with functional consent.
import {afterEach, describe, expect, it, vi} from "vitest";
import {readAdminReturn} from "@/utils/returnOrigin";
import {saveConsent} from "@/utils/consent";
import {manualDraftKey, siteBannerDismissedKey, STORAGE_TOWER_COLLAPSED} from "@/utils/storageKeys";

afterEach(() => {document.cookie = "cib_consent=; path=/; max-age=0";});

describe("functional storage", () => {
    it("a withdrawal removes the conveniences and keeps what the person typed", () => {
        vi.stubGlobal("fetch", () => Promise.resolve(new Response()));
        const draft = manualDraftKey("u", "e", "/manage/schedule", "form");
        sessionStorage.setItem(draft, "typed");
        localStorage.setItem(STORAGE_TOWER_COLLAPSED, "1");
        localStorage.setItem(siteBannerDismissedKey(1), "1");
        saveConsent({analytics: false, functional: false});
        expect(localStorage.getItem(STORAGE_TOWER_COLLAPSED)).toBeNull();
        expect(sessionStorage.getItem(draft)).toBe("typed");
        expect(localStorage.getItem(siteBannerDismissedKey(1))).toBe("1");
        sessionStorage.clear(); localStorage.clear(); vi.unstubAllGlobals();
    });

    it.each([["denied", 0], ["granted", 1]])("the way back to the admin with functional consent %s is written %i times", (value, writes) => {
        document.cookie = `cib_consent=analytics:denied,functional:${value}; path=/`;
        const setItem = vi.fn();
        expect(readAdminReturn("?from=https://admin.example.test/events", {setItem, getItem: () => null}, "https://admin.example.test")).toBeTruthy();
        expect(setItem).toHaveBeenCalledTimes(writes);
    });
});

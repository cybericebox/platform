// @vitest-environment jsdom
// Conveniences are written only with functional consent.
import {afterEach, describe, expect, it, vi} from "vitest";
import {readAdminReturn} from "@/utils/returnOrigin";

afterEach(() => {document.cookie = "cib_consent=; path=/; max-age=0";});

describe("functional storage", () => {
    it.each([["denied", 0], ["granted", 1]])("the way back to the admin with functional consent %s is written %i times", (value, writes) => {
        document.cookie = `cib_consent=analytics:denied,functional:${value}; path=/`;
        const setItem = vi.fn();
        expect(readAdminReturn("?from=https://admin.example.test/events", {setItem, getItem: () => null}, "https://admin.example.test")).toBeTruthy();
        expect(setItem).toHaveBeenCalledTimes(writes);
    });
});

import {describe, expect, it} from "vitest";
import {nonceScript} from "./csp";

describe("nonceScript", () => {
    it("gives the page nonce to the libraries that add style elements", () => {
        expect(nonceScript("abc+/=")).toBe('window.__nonce__=window.__webpack_nonce__="abc+/="');
    });
    it("does nothing without a nonce", () => expect(nonceScript(undefined)).toBe(""));
});

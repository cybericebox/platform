import {describe, expect, it} from "vitest";
import {NextRequest} from "next/server";
import {proxy} from "./proxy";

describe("a form the browser sent itself", () => {
    it("gets the same page again, without what was typed", async () => {
        const answer = await proxy(new NextRequest("https://demo.example.test/join?continue=n", {method: "POST", body: "Password=x", headers: {"content-type": "application/x-www-form-urlencoded"}}));
        expect(answer.status).toBe(303);
        expect(answer.headers.get("location")).toBe("/join?continue=n");
    });
});

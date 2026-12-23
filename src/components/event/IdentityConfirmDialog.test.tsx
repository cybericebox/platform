// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

vi.mock("@/i18n/t", () => ({t: (key: string) => key}));
vi.mock("./EventLoading", () => ({EventLoading: () => <div>loading</div>}));

import {confirmIdentity} from "@/lib/identityConfirm";
import {confirmable} from "@/api/stepUp";
import {IdentityConfirmDialog} from "./IdentityConfirmDialog";

const none = {HasSecondFactor: false, TOTPEnabled: false, Passkeys: 0, StepUpMethod: null, StepUpExpiresAt: null};
const json = (status: number, code: number, data?: unknown) => new Response(JSON.stringify({Status: {Code: code}, Data: data}), {status, headers: {"content-type": "application/json"}});

describe("IdentityConfirmDialog", () => {
    let status: object;
    const posts: unknown[] = [];
    beforeEach(() => {
        status = none;
        posts.length = 0;
        HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {this.open = true;};
        HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {this.open = false;};
        vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
            if (url.endsWith("/second-factor")) return json(200, 10000, status);
            if (url.endsWith("/account")) return json(200, 10000, {HasPassword: true});
            posts.push(JSON.parse(String(init?.body)));
            return json(200, 10000);
        }));
    });
    afterEach(() => {cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks();});

    const ask = async () => {
        let result!: Promise<boolean>;
        await act(async () => {result = confirmIdentity();});
        return {result};
    };
    const press = (name: string) => fireEvent.click(screen.getByRole("button", {name, hidden: true}));

    it("confirms with the password and the action goes on", async () => {
        render(<IdentityConfirmDialog />);
        const send = vi.fn().mockResolvedValueOnce(json(401, 53801)).mockResolvedValueOnce(json(200, 10000, "done"));
        let answer!: Promise<Response>;
        await act(async () => {answer = confirmable(send);});
        fireEvent.change(await screen.findByLabelText("stepUp.password"), {target: {value: "secret"}});
        press("stepUp.submit");
        expect((await answer).status).toBe(200);
        expect(posts).toEqual([{Method: "password", Password: "secret"}]);
        expect(send).toHaveBeenCalledTimes(2);
    });

    it("sends the passkey to the sign-in site and goes on once the session is confirmed", async () => {
        const open = vi.spyOn(window, "open").mockReturnValue(null);
        status = {...none, HasSecondFactor: true, Passkeys: 1};
        render(<IdentityConfirmDialog />);
        const {result} = await ask();
        await screen.findByText("stepUp.passkeyHint");
        press("stepUp.submitPasskey");
        expect(open).toHaveBeenCalledWith(expect.stringContaining("/step-up/?return_to="), "_blank", "noopener");
        status = {...status, StepUpMethod: "passkey", StepUpExpiresAt: new Date(Date.now() + 60_000).toISOString()};
        await act(async () => {window.dispatchEvent(new Event("focus"));});
        await expect(result).resolves.toBe(true);
        await waitFor(() => expect(screen.queryByText("stepUp.passkeyHint")).toBeNull());
        expect(posts).toEqual([]);
    });

    it("a cancel says no, and the refusal reaches the caller", async () => {
        render(<IdentityConfirmDialog />);
        let answer!: Promise<Response>;
        const send = vi.fn().mockResolvedValue(json(401, 53801));
        await act(async () => {answer = confirmable(send);});
        await screen.findByLabelText("stepUp.password");
        press("common.cancel");
        expect((await answer).status).toBe(401);
        expect(send).toHaveBeenCalledTimes(1);
    });
});

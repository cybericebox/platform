// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {manageApiError} from "@/api/manage";
import {registerSecondFactorNeeded} from "@/lib/secondFactorNeeded";
import {EventLoadError} from "./EventLoadError";

describe("a right that sleeps without a second factor", () => {
    afterEach(cleanup);

    it("opens the dialog for the refused call", async () => {
        const tell = vi.fn();
        const off = registerSecondFactorNeeded(tell);
        const error = await manageApiError(new Response(JSON.stringify({Status: {Code: 63817}}), {status: 403, headers: {"content-type": "application/json"}}));
        expect(tell).toHaveBeenCalledTimes(1);
        expect(error.code).toBe(3817);
        off();
    });

    it("is said in the block itself, with the way to add a factor and nothing to retry", () => {
        render(<EventLoadError message="Не вдалося завантажити команду" error={{status: 403, code: 3817}} onRetry={() => {}} />);
        expect(screen.getByText("Потрібен другий фактор")).toBeTruthy();
        expect(screen.getByRole("button", {name: "Відкрити безпеку"})).toBeTruthy();
        expect(screen.queryByText("Не вдалося завантажити команду")).toBeNull();
        expect(screen.queryByRole("button", {name: "Спробувати ще раз"})).toBeNull();
        expect(screen.queryByText(/3817/)).toBeNull();
    });
});

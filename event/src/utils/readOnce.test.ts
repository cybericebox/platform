import {expect, it, vi} from "vitest";
import {readOnce} from "./readOnce";

it("asks once for callers of the same turn and again later", async () => {
    const read = vi.fn(async (key: string) => key);
    const once = readOnce(read);
    await Promise.all([once("a"), once("a"), once("b")]);
    expect(read).toHaveBeenCalledTimes(2);
    await new Promise(resolve => setTimeout(resolve, 0));
    await once("a");
    expect(read).toHaveBeenCalledTimes(3);
});

it("joins a request on its way only when told to, and forgets a failed one", async () => {
    let fail = true;
    const read = vi.fn(() => new Promise<string>((resolve, reject) => setTimeout(() => fail ? reject(new Error("x")) : resolve("ok"), 5)));
    const once = readOnce(read, true);
    const first = once("a");
    await new Promise(resolve => setTimeout(resolve, 1));
    await expect(Promise.all([first, once("a")])).rejects.toThrow("x");
    expect(read).toHaveBeenCalledTimes(1);
    fail = false;
    await expect(once("a")).resolves.toBe("ok");
    expect(read).toHaveBeenCalledTimes(2);
});

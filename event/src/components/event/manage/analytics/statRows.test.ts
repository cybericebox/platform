import {describe, expect, it} from "vitest";
import {statRowSizes} from "./statRows";

const rows = (count: number, max: number) => {
    const sizes = statRowSizes(count, max), out: number[] = [];
    for (let at = 0; at < sizes.length; at += sizes[at]) out.push(sizes[at]);
    return out;
};

describe("the rows of the number tiles", () => {
    it("are even, without a lonely tile under full rows", () => {
        expect(rows(6, 6)).toEqual([6]);
        expect(rows(6, 5)).toEqual([3, 3]);
        expect(rows(7, 4)).toEqual([4, 3]);
        expect(rows(7, 3)).toEqual([3, 2, 2]);
        expect(rows(5, 4)).toEqual([3, 2]);
        expect(rows(3, 1)).toEqual([1, 1, 1]);
    });
});

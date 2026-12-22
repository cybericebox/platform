// @vitest-environment jsdom
import {describe, expect, it, vi} from "vitest";
import {renderHook} from "@testing-library/react";
import {useLinkedItem} from "./useLinkedForm";

const items = [{ID: "a"}, {ID: "b"}];

describe("useLinkedItem", () => {
    it("chooses the linked item once the list has it, and only once", () => {
        const select = vi.fn();
        const {rerender} = renderHook(({list}: {list?: typeof items}) => useLinkedItem("b", list, select), {initialProps: {list: undefined as typeof items | undefined}});
        expect(select).not.toHaveBeenCalled();
        rerender({list: items});
        expect(select).toHaveBeenCalledWith("b");
        // the list is read again (a new array): the user's own choice since then is not overridden
        rerender({list: [...items]});
        expect(select).toHaveBeenCalledTimes(1);
    });
    it("ignores a link to an item that is not there, and no link at all", () => {
        const select = vi.fn();
        renderHook(() => useLinkedItem("zzz", items, select));
        renderHook(() => useLinkedItem(null, items, select));
        expect(select).not.toHaveBeenCalled();
    });
});

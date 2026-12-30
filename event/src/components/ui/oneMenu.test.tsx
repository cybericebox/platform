// @vitest-environment jsdom
import {afterEach, describe, expect, it} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger} from "@ui/controls/dropdown-menu";

afterEach(cleanup);

const Menu = ({name}: {name: string}) => <DropdownMenu>
    <DropdownMenuTrigger>{name}</DropdownMenuTrigger>
    <DropdownMenuContent><DropdownMenuCheckboxItem checked>{`${name} item`}</DropdownMenuCheckboxItem></DropdownMenuContent>
</DropdownMenu>;

describe("the shared drop-down", () => {
    it("closes the open one when another opens, with no outside press to help", async () => {
        render(<><Menu name="first" /><Menu name="second" /></>);
        fireEvent.keyDown(screen.getByRole("button", {name: "first"}), {key: "Enter"});
        expect(await screen.findByRole("menuitemcheckbox", {name: "first item"})).toBeTruthy();
        fireEvent.keyDown(screen.getByText("second"), {key: "Enter"});
        expect(await screen.findByRole("menuitemcheckbox", {name: "second item"})).toBeTruthy();
        // By the DOM: a modal menu hides the other one from the accessibility tree without closing it.
        expect(document.querySelectorAll('[role="menu"]')).toHaveLength(1);
    });
});

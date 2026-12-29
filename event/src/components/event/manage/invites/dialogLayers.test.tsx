// @vitest-environment jsdom
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {afterEach, describe, expect, it} from "vitest";
import {EventDateTimePicker} from "@/components/ui/EventDateTimePicker";
import {EventMultiSelect} from "@/components/ui/EventMultiSelect";
import {EventSelect} from "@/components/ui/EventSelect";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {ManageDialog} from "./ManageDialog";

// A dialog stands on its backdrop (z-index 1100), and lists, calendars and menus render outside it, in the body.
// jsdom paints nothing, so the test reads the rule that lifts them and checks that every open one matches it.
const css = (path: string) => readFileSync(join(__dirname, path), "utf8");
const backdrop = Number(css("../../../../styles/modal.css").match(/\.ib-modal-backdrop\{[^}]*?z-index:(\d+)/)?.[1]);
const lift = css("../eventModal.css").match(/^([^\n{]*\[data-radix-popper-content-wrapper\])\{z-index:(\d+)!important\}/m);

const options = [{value: "a", label: "Alpha"}, {value: "b", label: "Beta"}];
const layers = {
    select: <EventSelect ariaLabel="trigger" value="a" options={options} onValueChange={() => {}} />,
    multiSelect: <EventMultiSelect ariaLabel="trigger" label="Who" emptyLabel="All" value={[]} options={options} onChange={() => {}} />,
    datePicker: <EventDateTimePicker id="when" ariaLabel="trigger" value="" onChange={() => {}} />,
    popover: <Popover><PopoverTrigger>trigger</PopoverTrigger><PopoverContent>body</PopoverContent></Popover>,
    menu: <DropdownMenu.Root><DropdownMenu.Trigger>trigger</DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content><DropdownMenu.Item>one</DropdownMenu.Item></DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>,
};

afterEach(cleanup);

describe("what opens from inside a dialog", () => {
    it.each(Object.entries(layers))("%s stands above the dialog", async (_name, control) => {
        render(<ManageDialog open onOpenChange={() => {}} title="Dialog" footer={null}>{control}</ManageDialog>);
        const trigger = screen.getByRole("button", {name: /trigger/});
        // A menu opens from the keyboard, a popover on a click.
        if (trigger.getAttribute("aria-haspopup") === "menu") fireEvent.keyDown(trigger, {key: "Enter"});
        else fireEvent.click(trigger);
        const wrapper = await waitFor(() => {
            const found = document.querySelector("[data-radix-popper-content-wrapper]");
            expect(found).not.toBeNull();
            return found as Element;
        });
        expect(lift, "no rule lifts floating layers over a dialog").not.toBeNull();
        expect(wrapper.matches(lift![1])).toBe(true);
        expect(Number(lift![2])).toBeGreaterThan(backdrop);
    });
});

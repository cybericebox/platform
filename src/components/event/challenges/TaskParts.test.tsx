// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {MachineList} from "./TaskParts";

afterEach(cleanup);

describe("MachineList", () => {
    it("lists every machine with its address and login and copies them", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, "clipboard", {value: {writeText}, configurable: true});
        render(<MachineList onOpen={vi.fn()} access={[
            {Device: "dc01", Port: 445, Protocol: "smb", URL: "", Address: "10.20.1.10", Login: "analyst"},
            {Device: "ws01", Port: 3389, Protocol: "rdp", URL: ""},
        ]} />);
        expect(screen.getByText("dc01")).toBeTruthy();
        expect(screen.getByText("10.20.1.10")).toBeTruthy();
        expect(screen.getByText("analyst")).toBeTruthy();
        expect(screen.getByText("ws01:3389")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Скопіювати 10.20.1.10"}));
        await waitFor(() => expect(writeText).toHaveBeenCalledWith("10.20.1.10"));
    });
    it("opens a web entry through the lab proxy", () => {
        const onOpen = vi.fn();
        render(<MachineList onOpen={onOpen} access={[{Device: "portal", Port: 443, Protocol: "https", URL: "https://portal-x.lab.test/"}]} />);
        fireEvent.click(screen.getByRole("button", {name: "Відкрити"}));
        expect(onOpen).toHaveBeenCalledWith("portal", 443);
    });
    it("draws nothing for a task without machines", () => {
        const {container} = render(<MachineList onOpen={vi.fn()} access={[]} />);
        expect(container.firstChild).toBeNull();
    });
});

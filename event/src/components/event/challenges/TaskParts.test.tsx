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
    it("names the kind of access and opens the screen of a virtual machine, or says it is still starting", () => {
        const onOpen = vi.fn();
        const {rerender} = render(<MachineList onOpen={onOpen} access={[{Device: "desktop", Port: 0, Protocol: "vnc", URL: "https://desktop-x--vnc.lab.test/"}]} />);
        expect(screen.getByText("Екран", {selector: "span"})).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Екран"}));
        expect(onOpen).toHaveBeenCalledWith("desktop", 0, true);
        rerender(<MachineList onOpen={onOpen} access={[{Device: "desktop", Port: 0, Protocol: "vnc", URL: ""}]} />);
        expect(screen.queryByRole("button", {name: "Екран"})).toBeNull();
        expect(screen.getByRole("status").textContent).toBe("Ще запускається…");
    });
    it("offers the VPN in the header only while it is not connected, and keeps the columns when a cell is empty", () => {
        const connect = vi.fn();
        const {container, rerender} = render(<MachineList onOpen={vi.fn()} connectVpn={connect} access={[
            {Device: "dc01", Port: 445, Protocol: "smb", URL: "", Address: "10.20.1.10", Login: "analyst"},
            {Device: "ws01", Port: 3389, Protocol: "rdp", URL: ""},
        ]} />);
        fireEvent.click(screen.getByRole("button", {name: "Підключити VPN"}));
        expect(connect).toHaveBeenCalled();
        expect([...container.querySelectorAll("li")].map(row => row.children.length)).toEqual([4, 4]);
        rerender(<MachineList onOpen={vi.fn()} access={[{Device: "dc01", Port: 445, Protocol: "smb", URL: ""}]} />);
        expect(screen.queryByRole("button", {name: "Підключити VPN"})).toBeNull();
    });
    it("draws nothing for a task without machines", () => {
        const {container} = render(<MachineList onOpen={vi.fn()} access={[]} />);
        expect(container.firstChild).toBeNull();
    });
});

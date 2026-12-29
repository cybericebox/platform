// @vitest-environment jsdom
import {afterEach, expect, it} from "vitest";
import {cleanup, render, screen, within} from "@testing-library/react";
import {AllocationFacts} from "./ResourceObservationFacts";
import {allocation} from "@/test/labObservations";
afterEach(cleanup);
it("keeps unknown usage and storage separate from retained quota", () => {
    render(<AllocationFacts resources={{...allocation, UsageAvailable: false}} />);
    expect(within(screen.getByText("Виміряне використання").parentElement!).getByText("Невідомо")).toBeTruthy();
    expect(screen.getByText("Утримана квота знімків").parentElement?.textContent).toContain("4 КіБ");
    expect(screen.getByText("Фізичне сховище").parentElement?.textContent).toContain("Невідомо");
});

it("does not turn unknown runtime or absent observation time into zero held/released capacity", () => {
    render(<AllocationFacts resources={{...allocation, RuntimeState: "Unknown", AllocatedRequests: {CPUMillicores: "0", MemoryBytes: "0"}}} />);
    expect(screen.getByText("Утримані ресурси").parentElement?.textContent).toContain("Невідомо");
    expect(screen.getByText("Підтверджено звільнено").parentElement?.textContent).toContain("Невідомо");
});

it("requires an explicit parent identity fence before trusting allocation release", () => {
    render(<AllocationFacts resources={{...allocation, RuntimeState: "Released", ReleasedRequests: {CPUMillicores: "500", MemoryBytes: "1024"}, PhysicalStorageBytesAvailable: true, PhysicalStorageBytes: "512"}} />);
    expect(screen.getByText("Підтверджено звільнено").parentElement?.textContent).toContain("Невідомо");
    expect(screen.getByText("Фізичне сховище").parentElement?.textContent).toContain("Невідомо");
});

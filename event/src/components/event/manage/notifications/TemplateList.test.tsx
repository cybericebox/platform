// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {TemplateList} from "./TemplateList";

vi.mock("next/navigation", () => ({useSearchParams: () => new URLSearchParams(window.location.search)}));
vi.mock("@host/api/tablePrefs", () => ({getTablePrefs: () => Promise.resolve(null), putTablePrefs: vi.fn(), deleteTablePrefs: vi.fn()}));

afterEach(() => {cleanup(); window.localStorage.clear(); window.history.replaceState(null, "", "/");});

const FINISHED = "participant.event.finished";
const STARTED = "participant.event.started";
const version = (ID: string, NotificationType: string, Status: "draft" | "published", Source: "platform" | "event" = "event") => ({ID, NotificationType, Status, UpdatedAt: "2026-10-01T10:00:00Z", Source});
const row = {SignalType: STARTED, Channel: "email" as const, Enabled: true, Required: false, Audience: "participants"};

function list(onToggle = vi.fn()) {
    return render(<TemplateList scope="e:email" title="Листи" state="ready" onRetry={vi.fn()} errorMessage="" emptyMessage="" signals={[FINISHED, STARTED]} rows={[row as never]}
        templates={[version("1", FINISHED, "published"), version("2", FINISHED, "draft"), version("3", STARTED, "published", "platform")]} basePath="/manage/notifications/templates/email" canManage onToggle={onToggle} />);
}

describe("template list", () => {
    it("marks only the changed template, with one link to its versions", async () => {
        list();
        await screen.findByRole("switch");
        const [, finished, started] = screen.getAllByRole("row");
        expect(within(finished).getByText("Опублікована")).toBeTruthy();
        expect(within(finished).getByRole("link", {name: "Версії (2)"}).getAttribute("href")).toBe(`/manage/notifications/templates/email/${FINISHED}`);
        expect(within(started).queryByText("Шаблон за замовчуванням")).toBeNull();
        expect(within(started).queryByRole("link", {name: /Версії/})).toBeNull();
    });

    it("switches the sending of a signal", async () => {
        const toggle = vi.fn();
        list(toggle);
        await screen.findByRole("switch");
        fireEvent.click(screen.getByRole("switch"));
        expect(toggle).toHaveBeenCalledWith(STARTED, false);
    });
});

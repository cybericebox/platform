// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import type {ReactElement} from "react";
import {t} from "@/i18n/t";
import {ManageApiError} from "@/api/manage";
import {TemplateTestDialog} from "./TemplateTestDialog";

vi.mock("react-hot-toast", () => ({default: {success: vi.fn(), dismiss: vi.fn()}}));

const variables = [{Name: "team_name", Description: "Команда", Default: "Приклад"}, {Name: "event_name", Description: "Захід", Default: "CTF"}];
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };
afterEach(cleanup);

describe("TemplateTestDialog", () => {
    it("asks only what the organiser may change and sends only what was changed", async () => {
        const send = vi.fn().mockResolvedValue({Recipient: "me@x.test"}), close = vi.fn();
        render(<TemplateTestDialog title="Тест" variables={variables} send={send} onClose={close} />);
        fireEvent.click(screen.getByRole("button", {name: t("ui.templateTest.variables", {count: 1})}));
        expect(screen.queryByLabelText("Захід")).toBeNull();
        fireEvent.change(screen.getByLabelText("Команда"), {target: {value: "0xDEAD"}});
        fireEvent.click(screen.getByRole("button", {name: t("ui.templateTest.send")}));
        await waitFor(() => expect(close).toHaveBeenCalled());
        expect(send).toHaveBeenCalledWith({team_name: "0xDEAD"});
    });
    it("says where the test of a site message came and opens it from there", async () => {
        const {default: toast} = await import("react-hot-toast");
        vi.mocked(toast.success).mockClear();
        const opened = vi.fn();
        window.addEventListener("cybericebox:inbox-open", opened);
        render(<TemplateTestDialog inbox title="Тест" variables={[]} send={vi.fn().mockResolvedValue({Recipient: "me@x.test"})} onClose={vi.fn()} />);
        fireEvent.click(screen.getByRole("button", {name: t("ui.templateTest.send")}));
        await waitFor(() => expect(toast.success).toHaveBeenCalled());
        const message = vi.mocked(toast.success).mock.calls[0][0] as unknown as (current: {id: string}) => ReactElement;
        cleanup();
        render(message({id: "1"}));
        expect(screen.getByText(t("manage.email.testInbox"), {exact: false})).toBeTruthy();
        expect(document.body.textContent).not.toContain("me@x.test");
        fireEvent.click(screen.getByRole("button", {name: t("manage.email.openInbox")}));
        expect(opened).toHaveBeenCalled();
        window.removeEventListener("cybericebox:inbox-open", opened);
    });
    it("says in the dialog that there were too many tests", async () => {
        const send = vi.fn().mockRejectedValue(new ManageApiError(429));
        render(<TemplateTestDialog title="Тест" variables={[]} send={send} onClose={vi.fn()} />);
        fireEvent.click(screen.getByRole("button", {name: t("ui.templateTest.send")}));
        expect((await screen.findByRole("alert")).textContent).toBe(t("manage.email.testTooMany"));
        expect(send).toHaveBeenCalledWith({});
    });
});

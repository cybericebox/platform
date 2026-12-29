// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {registerSecondFactorNeeded} from "@/lib/secondFactorNeeded";
import {ManagerContext, useCanExport, useExportGate} from "./managerContext";

afterEach(cleanup);

function Export({run}: {run: () => void}) {
    const can = useCanExport(), gate = useExportGate();
    return can ? <button type="button" onClick={gate(run)}>CSV</button> : null;
}
const mount = (run: () => void, canExport: boolean, inactive: string[] = []) => render(<ManagerContext.Provider value={{event: {} as never, canManage: true, canExport, inactive}}><Export run={run} /></ManagerContext.Provider>);

describe("export with a second factor", () => {
    it("keeps the button while the right sleeps, says what is missing and sends nothing", () => {
        const run = vi.fn(), asked = vi.fn();
        const off = registerSecondFactorNeeded(asked);
        mount(run, false, ["event.export"]);
        fireEvent.click(screen.getByRole("button", {name: "CSV"}));
        expect(asked).toHaveBeenCalled();
        expect(run).not.toHaveBeenCalled();
        off();
    });
    it("exports when the right acts and shows nothing without it", () => {
        const run = vi.fn();
        mount(run, true);
        fireEvent.click(screen.getByRole("button", {name: "CSV"}));
        expect(run).toHaveBeenCalled();
        cleanup();
        mount(run, false);
        expect(screen.queryByRole("button")).toBeNull();
    });
});

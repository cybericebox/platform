// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {defaultLiveLayout, type LiveLayout} from "@/api/manageLive";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {t} from "@/i18n/t";
import {LiveBrandSettings} from "./LiveBrandSettings";

afterEach(cleanup);

const event = {EventID: "e", Theme: {Brand: "#211A52", Accent: "", AccentLight: "#211A52", AccentDark: "#E6E6EE", AccentLive: "#FFFFFF", Version: 1}} as unknown as PublicEventInfo;

function mount(layout = defaultLiveLayout(), props: {canApplyAll?: boolean; onApplyAll?: () => Promise<void>} = {}) {
    const onChange = vi.fn<(layout: LiveLayout) => void>(), onApplyAll = vi.fn(props.onApplyAll ?? (async () => undefined));
    render(<LiveBrandSettings eventID="e" event={event} layout={layout} disabled={false} canApplyAll={props.canApplyAll ?? true} onChange={onChange} onApplyAll={onApplyAll} />);
    return {onChange, onApplyAll};
}

describe("LiveBrandSettings", () => {
    it("sets the background and keeps the rest unset", () => {
        const {onChange} = mount();
        fireEvent.change(screen.getByLabelText(t("manage.live.brand.background")), {target: {value: "#102030"}});
        expect(onChange.mock.calls[0][0].brand).toEqual({background: "#102030"});
    });

    it("warns when the text is hard to read", () => {
        mount({...defaultLiveLayout(), brand: {background: "#101010", text: "#202020"}});
        expect(screen.getByText(t("manage.live.brand.warnText"))).toBeTruthy();
    });

    it("applies the look to all screens, only when there are others", async () => {
        const {onApplyAll} = mount({...defaultLiveLayout(), brand: {background: "#101010"}});
        fireEvent.click(screen.getByRole("button", {name: t("manage.live.brand.applyAll")}));
        await waitFor(() => expect(onApplyAll).toHaveBeenCalledTimes(1));
        cleanup();
        mount(defaultLiveLayout(), {canApplyAll: false});
        expect(screen.queryByRole("button", {name: t("manage.live.brand.applyAll")})).toBeNull();
    });

    it("resets the brand", () => {
        const {onChange} = mount({...defaultLiveLayout(), brand: {background: "#101010"}});
        fireEvent.click(screen.getByRole("button", {name: t("manage.live.brand.reset")}));
        expect(onChange.mock.calls[0][0].brand).toBeUndefined();
    });
});

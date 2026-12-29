// @vitest-environment jsdom
import {cleanup, render, screen} from "@testing-library/react";
import {afterEach, describe, expect, it, vi} from "vitest";
import {t} from "@/i18n/t";
import {BeforePublish} from "./BeforePublish";

const viewer = vi.hoisted(() => ({canManage: true}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => viewer}));
vi.mock("../setup/useSetup", () => ({useSetup: () => undefined}));
vi.mock("./useOverview", () => ({useOverview: () => ({data: undefined})}));
vi.mock("@/components/event/manage/PageLine", () => ({PageName: () => null, PageAction: ({children}: {children: React.ReactNode}) => <>{children}</>}));

afterEach(cleanup);

describe("«Головна» before the event is published", () => {
    it.each([[true, "manage.now.continueSetup"], [false, "manage.now.viewSetup"]])("names the way to the preparation by the right to change it: %s", (canManage, key) => {
        viewer.canManage = canManage;
        render(<BeforePublish eventID="e" start={null} end={null} />);
        expect(screen.getByRole("link", {name: t(key)}).getAttribute("href")).toBe("/manage/setup");
    });
});

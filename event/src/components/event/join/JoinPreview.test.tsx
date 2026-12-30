// @vitest-environment jsdom
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {ReactNode} from "react";
import type {PublicEventInfo} from "@/types/publicEventInfo";
import {ParticipantPreviewProvider, useParticipantPreview} from "../ParticipantPreview";
import {JoinPreview} from "./JoinPreview";

vi.mock("next/navigation", () => ({usePathname: () => "/join", useRouter: () => ({push: vi.fn()})}));
vi.mock("@/api/clientAuth", () => ({getCurrentUser: async () => ({ID: "00000000-0000-4000-8000-000000000001"})}));
vi.mock("@/api/manage", async importOriginal => ({...await importOriginal<typeof import("@/api/manage")>(), getManageAccess: async () => ({CanManage: true})}));
vi.mock("@/api/manageTeamFields", () => ({getManageTeamFields: async () => null}));
vi.mock("next/link", () => ({default: ({href, children, ...rest}: {href: string; children: ReactNode}) => <a href={href} {...rest}>{children}</a>}));
vi.mock("@/components/event/EventLoading", () => ({EventLoading: ({label}: {label?: string}) => <div>{label}</div>}));
const formState = vi.hoisted(() => ({empty: false}));
vi.mock("@/api/manageParticipantForm", async importOriginal => ({
    ...(await importOriginal<typeof import("@/api/manageParticipantForm")>()),
    getManageParticipantForm: async () => formState.empty ? ({Version: 1, Enabled: false, Required: false, Document: {blocks: []}}) : ({
        Version: 1, Enabled: true, Required: true,
        Document: {blocks: [{type: "field", id: "b1", key: "school", label: "Школа", input: "text", required: true, editable: true}, {type: "field", id: "private", key: "internal", label: "Внутрішня примітка", input: "text", staffOnly: true}]},
    }),
}));

const fetchMock = vi.fn();
const event = (extra: Partial<PublicEventInfo> = {}) => ({EventID: "event-1", Name: "Олімпіада", Participation: 0, Registration: 1, ...extra}) as PublicEventInfo;

function ParticipantPreviewEntry({eventID, registration}: {eventID: string; registration?: number}) {
    const preview = useParticipantPreview();
    return <button type="button" onClick={() => preview.start(eventID, registration)}>Тестувати як учасник</button>;
}
function view(info: PublicEventInfo, warm = false) {
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    client.setQueryData(["event-current-user"], {ID: "00000000-0000-4000-8000-000000000001"});
    client.setQueryData(["event-management-access", info.EventID], {CanManage: true});
    if (warm) client.setQueryData(["event-management-participant-form", info.EventID], {Version: 1, Enabled: true, Required: true, Document: {blocks: [
        {type: "field", id: "b1", key: "school", label: "Школа", input: "text", required: true, editable: true},
        {type: "field", id: "private", key: "internal", label: "Внутрішня примітка", input: "text", staffOnly: true},
    ]}});
    const mounted = render(<QueryClientProvider client={client}><ParticipantPreviewProvider><ParticipantPreviewEntry eventID={info.EventID} registration={info.Registration} /><ActivePreview event={info} /></ParticipantPreviewProvider></QueryClientProvider>);
    return {...mounted, client};
}

function ActivePreview({event}: {event: PublicEventInfo}) {const preview = useParticipantPreview(event.EventID); return preview.active ? <JoinPreview event={event} /> : null;}


const writes = () => fetchMock.mock.calls.filter(([, init]) => ["POST", "PUT", "PATCH", "DELETE"].includes(String(init?.method ?? "GET").toUpperCase()));

beforeEach(() => { formState.empty = false; sessionStorage.clear(); localStorage.clear(); HTMLDialogElement.prototype.showModal = function () {this.open = true;}; HTMLDialogElement.prototype.close = function () {this.open = false;}; fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("ends the demonstration's registration approved, with no chooser and nothing written to the server", async () => {
    view(event({Participation: 1, Registration: 2}));
    fireEvent.click(await screen.findByRole("button", {name: "Тестувати як учасник"}));
    const input = await screen.findByLabelText(/Школа/);
    expect(screen.queryByRole("button", {name: /Результат заявки/})).toBeNull();
    fireEvent.click(screen.getByRole("button", {name: "Надіслати заявку"}));
    // The message sits under its question, so it does not repeat the question.
    expect(screen.getByRole("alert").textContent).toBe("Обовʼязкове поле");
    expect(input.getAttribute("aria-describedby")).toContain(screen.getByRole("alert").id);
    fireEvent.change(input, {target: {value: "Ліцей"}});
    fireEvent.click(screen.getByRole("button", {name: "Надіслати заявку"}));
    expect(screen.getByRole("dialog", {name: "Ви зареєстровані"})).toBeTruthy();
    expect(screen.getByRole("link", {name: "Перейти до команди"}).getAttribute("href")).toBe("/team");
    expect(writes()).toEqual([]);
});

it.each([false, true])("filters staff-only fields for preview without changing the management cache (warm=%s)", async warm => {
    const {client} = view(event(), warm);
    fireEvent.click(await screen.findByRole("button", {name: "Тестувати як учасник"}));
    await screen.findByLabelText(/Школа/);
    expect(screen.queryByLabelText(/Внутрішня примітка/)).toBeNull();
    const cached = client.getQueryData<{Document: {blocks: {key: string}[]}}>(["event-management-participant-form", "event-1"]);
    expect(cached?.Document.blocks.some(field => field.key === "internal")).toBe(true);
});

it("opens the same modal as a direct /join for an event without fields", async () => {
    formState.empty = true;
    view(event({Registration: 2}));
    fireEvent.click(await screen.findByRole("button", {name: "Тестувати як учасник"}));
    expect(await screen.findByRole("button", {name: /Підтвердити участь|Надіслати/})).toBeTruthy();
    fireEvent.click(screen.getByRole("button", {name: "Підтвердити участь"}));
    expect(screen.getByRole("dialog", {name: /Ви зареєстровані|Схвалено|Заявку/})).toBeTruthy();
    expect(writes()).toHaveLength(0);
});

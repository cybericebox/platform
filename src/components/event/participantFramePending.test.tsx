import {describe, expect, it, vi} from "vitest";
import {renderToString} from "react-dom/server";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {AppShell} from "./AppShell";

const path = vi.hoisted(() => ({value: "/challenges"}));
vi.mock("next/navigation", () => ({usePathname: () => path.value, useRouter: () => ({refresh: () => {}})}));
vi.mock("./PrivateEventBootstrap", () => ({PrivateEventBootstrap: () => <div>bootstrap</div>}));

const event = {EventID: "event-1", Name: "Cup of Frost", LogoURL: "/logo.png"} as never;
// what the server sends: the first frame, before any script
const firstFrame = (props: {event: typeof event | null; signedIn?: boolean; route?: string}) => {
    path.value = props.route ?? "/challenges";
    return renderToString(<QueryClientProvider client={new QueryClient()}><AppShell event={props.event} signedIn={props.signedIn} unavailable={false}><h1>page</h1></AppShell></QueryClientProvider>);
};

describe("the participant frame before the person is known", () => {
    it("stands on a participant's address for a signed-in browser, with the event only", () => {
        const html = firstFrame({event, signedIn: true});
        expect(html).toContain("event-frame-pending");
        expect(html).toContain("Cup of Frost");
        expect(html).not.toContain("ib-tower__item");
        expect(html).not.toContain("<button");
        expect(html).not.toContain("<a ");
    });

    it("is not drawn without the sign-in hint or on another address", () => {
        expect(firstFrame({event})).not.toContain("event-frame-pending");
        expect(firstFrame({event, signedIn: true, route: "/forms"})).not.toContain("event-frame-pending");
    });

    it("tells an outsider of a hidden event nothing: no frame, no name, no logo", () => {
        const html = firstFrame({event: null, signedIn: true});
        expect(html).not.toContain("event-frame-pending");
        expect(html).not.toContain("Cup of Frost");
        expect(html).not.toContain("<img");
    });
});

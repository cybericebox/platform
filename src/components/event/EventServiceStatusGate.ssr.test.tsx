// @vitest-environment node
import {renderToString} from "react-dom/server";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {describe, expect, it, vi} from "vitest";

vi.mock("next/navigation", () => ({useRouter: () => ({refresh: vi.fn()})}));

import {EventServiceStatusGate} from "./EventServiceStatusGate";

describe("EventServiceStatusGate on the server", () => {
    it("renders the overlay when the server could not read the event, with no browser around", () => {
        expect(typeof document).toBe("undefined");
        const html = renderToString(<QueryClientProvider client={new QueryClient()}><EventServiceStatusGate serverUnavailable /></QueryClientProvider>);
        expect(html).toContain("ib-service-down__card");
    });
});

import {expect, it} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {EmptyState} from "@/components/ui/EmptyState";
import {LiveLinkClosed} from "./LiveScreen";

it("a screen link that was revoked or ran out shows the dead link, not the lock", () => {
    const html = renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><LiveLinkClosed /></QueryClientProvider>);
    expect(html).toContain('data-state-picture="deadlink"');
    expect(html).not.toContain('data-state-picture="noaccess"');
});

it("the empty state of an invitation that no longer works has the same picture", () => {
    expect(renderToStaticMarkup(<EmptyState picture="deadlink" message="x" />)).toContain('data-state-picture="deadlink"');
});

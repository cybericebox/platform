"use client";

import {type AnchorHTMLAttributes, type MouseEvent} from "react";
import {internalPath} from "@/utils/internalPath";
import {useOptionalRouter} from "@/utils/useOptionalRouter";
import {safeLinkHref} from "@/utils/safeUrl";

/**
 * A link whose address comes from content (a page block, an organiser's text, a message). On this event's own site it
 * opens in place, keeping the frame and the cached data; anything else behaves as the anchor says (target, rel). The
 * callers check the address for their own rules; an address that is not a site path, an anchor or a web address is no link
 * here in any case.
 */
export function ContentLink({href: address, onClick, onPointerEnter, onFocus, children, ...props}: AnchorHTMLAttributes<HTMLAnchorElement> & {href: string}) {
    const href = safeLinkHref(address, {schemes: ["https:", "http:", "mailto:"], anchors: true}) ?? undefined;
    // without a router the anchor stays a plain one
    const router = useOptionalRouter();
    const prefetch = () => {
        const path = router && href && internalPath(href);
        if (path) router!.prefetch(path);
    };
    function follow(event: MouseEvent<HTMLAnchorElement>) {
        onClick?.(event);
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || props.download !== undefined) return;
        const path = router && href && internalPath(href);
        if (!path) return;
        event.preventDefault();
        router!.push(path);
    }
    return <a {...props} href={href} onClick={follow}
        onPointerEnter={event => {onPointerEnter?.(event); prefetch();}}
        onFocus={event => {onFocus?.(event); prefetch();}}>{children}</a>;
}

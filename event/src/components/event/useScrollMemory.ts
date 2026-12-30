import {useEffect, useLayoutEffect, useRef, type RefObject} from "react";
import {usePathname} from "next/navigation";

// The participant frame and the manager shell scroll their own block, not the window, so the router cannot restore it.
// The block stays mounted between pages: each page remembers its place, «back» and «forward» return to it, a page opened
// anew starts at the top.
const places = new Map<string, number>();
// How long to wait for the returning page to grow tall enough again.
const RESTORE_MS = 2000;

export function forgetScrollPlaces() {
    places.clear();
}

export function useScrollMemory(ref: RefObject<HTMLElement | null>) {
    const pathname = usePathname();
    // A module of «Tasks» is a page of its own; its tasks and the other parameters (filters, tabs) keep the place.
    const [, first, module = ""] = pathname.split("/");
    const key = first === "challenges" ? `challenges ${module}` : pathname;
    const returning = useRef(false);
    const attached = useRef<{node: HTMLElement | null; key: string | null; detach?: () => void}>({node: null, key: null});

    useEffect(() => {
        const onPop = () => {returning.current = true;};
        window.addEventListener("popstate", onPop);
        return () => window.removeEventListener("popstate", onPop);
    }, []);

    // After every render: the block may appear only once the shell knows the person's rights.
    useLayoutEffect(() => {
        const node = ref.current;
        const current = attached.current;
        if (!node || node === current.node && key === current.key) return;
        current.detach?.();
        const moved = current.key !== null && current.key !== key;
        current.node = node;
        current.key = key;
        const target = returning.current ? places.get(key) ?? 0 : 0;
        returning.current = false;
        let observer: MutationObserver | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const stop = () => {
            observer?.disconnect();
            observer = undefined;
            clearTimeout(timer);
        };
        if (moved && !window.location.hash) {
            node.scrollTop = target;
            if (node.scrollTop < target) {
                observer = new MutationObserver(() => {
                    node.scrollTop = target;
                    if (node.scrollTop >= target) stop();
                });
                observer.observe(node, {childList: true, subtree: true});
                timer = setTimeout(stop, RESTORE_MS);
            }
        }
        // While it waits for the content, only the reader's own scrolling counts.
        const onScroll = () => {if (!observer) places.set(key, node.scrollTop);};
        node.addEventListener("scroll", onScroll, {passive: true});
        node.addEventListener("wheel", stop, {passive: true});
        node.addEventListener("touchstart", stop, {passive: true});
        current.detach = () => {
            stop();
            node.removeEventListener("scroll", onScroll);
            node.removeEventListener("wheel", stop);
            node.removeEventListener("touchstart", stop);
        };
    });

    useEffect(() => {
        const current = attached.current;
        return () => {current.detach?.(); current.node = null;};
    }, []);
}

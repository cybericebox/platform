import {useEffect, useState, type CSSProperties} from "react";

// The window is drawn at a real size and scaled into its frame. It keeps at least 960px of width, so nothing is squeezed;
// a low frame scales it a little further, to show more of the page, but never so far that words cannot be read. A
// phone's frame gets a phone's page.
export function windowScale(width: number, height: number): number {
    if (width < 500) return width / 390;
    return Math.min(1, width / 960, Math.max(0.66, height / 430));
}

export function useScaledWindow() {
    const [node, frame] = useState<HTMLDivElement | null>(null);
    const [box, setBox] = useState<CSSProperties>();
    useEffect(() => {
        if (!node || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(([entry]) => {
            const {width, height} = entry.contentRect;
            if (!width || !height) return;
            const scale = windowScale(width, height);
            setBox({width: width / scale, height: height / scale, transform: `scale(${scale})`});
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, [node]);
    return {frame, box};
}

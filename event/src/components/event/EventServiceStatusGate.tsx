"use client";

import { useT } from "@/i18n/useT"
import {useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent} from "react";
import {useRouter} from "next/navigation";
import {useQueryClient} from "@tanstack/react-query";
import {EventButton} from "@/components/ui/EventButton";
import {ServerDownPicture} from "@ui/state-pictures/StatePicture";
import {PageOutline} from "@ui/page-outline/PageOutline";
import {
    getServiceStatus,
    installServiceStatusTracking,
    onServiceRestored,
    probeService,
    reportServiceAvailable,
    startOutageGrace,
    subscribeServiceStatus,
} from "@/utils/serviceStatus";
import "@/styles/service-down.css";

// The element AppShell wraps around the shell: the overlay dims it and makes it inert.
export const APP_ROOT_ID = "event-app-root";

installServiceStatusTracking();

// A failed call is confirmed by two probes 15 s apart (see startOutageGrace), so
// a short backend restart never flashes the modal.
// Seconds between automatic tries while the outage lasts.
const BACKOFF_S = [3, 5, 10, 20, 30];

function backoff(attempt: number): number {
    return BACKOFF_S[Math.min(attempt, BACKOFF_S.length - 1)] * 1000;
}

type Area = {top: number; left: number; zIndex: number};

// Just under the site header (z-index 40), and under the phone menu and the account menus.
const UNDER_HEADER = 39;

// The page behind stays rendered, dimmed and inert. With a site header on screen only the content (main and footer) is
// covered, so the header and the side menu keep working; without one the whole app is.
function useCoveredArea(): Area | null {
    const [area, setArea] = useState<Area | null>(null);
    useLayoutEffect(() => {
        const root = document.getElementById(APP_ROOT_ID);
        if (!root) return;
        let covered: Element[] = [];
        const release = (element: Element) => {
            element.classList.remove("ib-service-down-behind");
            element.removeAttribute("inert");
            element.removeAttribute("aria-hidden");
        };
        const cover = (next: Element[]) => {
            covered.filter(element => !next.includes(element)).forEach(release);
            for (const element of next) {
                element.classList.add("ib-service-down-behind");
                element.setAttribute("inert", "");
                element.setAttribute("aria-hidden", "true");
            }
            covered = next;
        };
        const place = () => {
            const bar = root.querySelector("header.ib-topbar, header.ib-navbar, header.ib-event-shell__mbar, [data-topbar]");
            const main = root.querySelector("main");
            if (!bar || !main) {
                cover([root]);
                setArea(null);
                return;
            }
            cover([main, ...[...root.querySelectorAll("footer")].filter(footer => !main.contains(footer))]);
            // the participant's bar is for phones: on a wide screen it is hidden and only the side menu stays
            const top = Math.max(0, Math.round(bar.getBoundingClientRect().bottom));
            const left = Math.max(0, Math.round(main.getBoundingClientRect().left));
            setArea(old => old?.top === top && old.left === left ? old : {top, left, zIndex: UNDER_HEADER});
        };
        place();
        // the header or the content may be replaced (the frame arrives, another screen) or move (window size)
        const observer = new MutationObserver(place);
        observer.observe(document.body, {childList: true, subtree: true});
        window.addEventListener("resize", place);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", place);
            cover([]);
        };
    }, []);
    return area;
}

function OutageOverlay({onCheck}: {onCheck: () => Promise<void>}) {
    const t = useT()
    const cardRef = useRef<HTMLDivElement>(null);
    const titleId = useId();
    const textId = useId();
    const attemptRef = useRef(0);
    const [deadline, setDeadline] = useState(() => Date.now() + backoff(0));
    const [now, setNow] = useState(() => Date.now());
    const [checking, setChecking] = useState(false);
    const checkingRef = useRef(false);

    const check = useCallback(async () => {
        if (checkingRef.current) return;
        checkingRef.current = true;
        setChecking(true);
        try {
            await onCheck();
        } finally {
            attemptRef.current += 1;
            checkingRef.current = false;
            setChecking(false);
            const at = Date.now();
            setNow(at);
            setDeadline(at + backoff(attemptRef.current));
        }
    }, [onCheck]);

    // the server renders this overlay too (its read of the event failed): no document there
    const [opener] = useState(() => typeof document === "undefined" ? null : document.activeElement as HTMLElement | null);
    const area = useCoveredArea();
    // Focus moves into the card and goes back where it was.
    useEffect(() => {
        cardRef.current?.querySelector<HTMLElement>("button")?.focus();
        return () => { if (opener?.isConnected) opener.focus(); };
    }, [opener]);

    useEffect(() => {
        if (checking) return;
        const id = window.setInterval(() => {
            const at = Date.now();
            setNow(at);
            if (at >= deadline) void check();
        }, 1000);
        return () => window.clearInterval(id);
    }, [checking, deadline, check]);

    // With the whole app covered, Esc does nothing and Tab stays on the card's button; a site header stays reachable.
    function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        if (!area && (event.key === "Escape" || event.key === "Tab")) event.preventDefault();
    }

    const seconds = Math.max(1, Math.ceil((deadline - now) / 1000));
    return <div className="ib-service-down" style={area ?? undefined} onKeyDown={onKeyDown}>
        <div ref={cardRef} className="ib-service-down__card" role="alertdialog" aria-modal={area ? undefined : true} aria-labelledby={titleId} aria-describedby={textId} tabIndex={-1}>
            <ServerDownPicture />
            <PageOutline kind="network" />
            <h2 className="ib-service-down__title" id={titleId}>{t("shell.unavailable.title")}</h2>
            <p className="ib-service-down__text" id={textId}>{t("shell.unavailable.body")}</p>
            <p className="ib-service-down__status" role="status" aria-live="polite">{checking ? t("shell.unavailable.checking") : t("shell.unavailable.nextTry", {seconds})}</p>
            <EventButton className="ib-btn ib-btn--block" busy={checking} busyLabel={t("common.busy.checking")} onClick={() => void check()}>{t("shell.unavailable.retryNow")}</EventButton>
        </div>
    </div>;
}

// App-wide outage modal. The API calls report network failures and 5xx into the
// status store; `serverUnavailable` says the server-side event fetch already
// failed. The page stays rendered underneath (its header and side menu stay usable); it cannot be dismissed and
// closes by itself once the API answers, then failed data is fetched again.
export function EventServiceStatusGate({serverUnavailable = false}: {serverUnavailable?: boolean}) {
    const status = useSyncExternalStore(subscribeServiceStatus, getServiceStatus, () => "up" as const);
    const router = useRouter();
    const queryClient = useQueryClient();

    // After an outage everything is read again. After one failed call the failed reads are asked once more, and only
    // once: a read that keeps failing must not put its block back to the loader every time another probe answers.
    useEffect(() => onServiceRestored(wasDown => {
        if (wasDown) void queryClient.invalidateQueries();
        else void queryClient.refetchQueries({type: "active", predicate: query => query.state.status === "error" && query.state.errorUpdateCount <= 1});
    }), [queryClient]);

    useEffect(() => {
        if (status !== "suspect") return;
        return startOutageGrace(() => probeService());
    }, [status]);

    const onCheck = useCallback(async () => {
        if (!await probeService()) return;
        reportServiceAvailable();
        // The layout read the event on the server; render it again with the event data.
        if (serverUnavailable) router.refresh();
    }, [serverUnavailable, router]);

    if (!serverUnavailable && status !== "down") return null;
    return <OutageOverlay onCheck={onCheck} />;
}

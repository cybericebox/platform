import {isEventSelfRequest, reportEventNotFound} from "./eventGone";
import {apiOrigin} from "./origins";
import {fetchWithOverloadRetry, isOverloadResponse} from "@/api/retry";

// Backend reachability, shared by every browser API call. A network failure or a
// 5xx marks the service "suspect"; the gate confirms with two probes 15 s apart before it shows
// the outage modal ("down") and reports recovery ("up").
export type ServiceStatus = "up" | "suspect" | "down";

let status: ServiceStatus = "up";
const listeners = new Set<() => void>();
// wasDown: the outage was confirmed (the modal showed); false: one failed call, and the probe then answered.
const restoredListeners = new Set<(wasDown: boolean) => void>();

function emit() {
    listeners.forEach(listener => listener());
}

export function getServiceStatus(): ServiceStatus {
    return status;
}

export function isServiceDown(): boolean {
    return status !== "up";
}

export function reportServiceUnavailable(): void {
    if (status !== "up") return;
    status = "suspect";
    emit();
}

export function confirmServiceUnavailable(): void {
    if (status === "down") return;
    status = "down";
    emit();
}

export function reportServiceAvailable(): void {
    if (status === "up") return;
    const wasDown = status === "down";
    status = "up";
    emit();
    restoredListeners.forEach(listener => listener(wasDown));
}

export function subscribeServiceStatus(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function onServiceRestored(listener: (wasDown: boolean) => void): () => void {
    restoredListeners.add(listener);
    return () => restoredListeners.delete(listener);
}

export function isUnavailableStatus(code: number): boolean {
    return code >= 500 && code <= 599;
}

function requestURL(input: RequestInfo | URL): string {
    if (typeof input === "string") return input;
    if (input instanceof URL) return input.href;
    return input.url;
}

// The API's Server-Sent Events endpoints. A stream ends and reconnects by design
// (server lifetime, proxy idle timeout), so its failures never mean an outage.
const STREAM_PATH = /\/(?:results|solution-attempts)\/live(?:[?#]|$)/;

export function isStreamRequest(input: RequestInfo | URL, init?: RequestInit): boolean {
    if (STREAM_PATH.test(requestURL(input))) return true;
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    return headers.get("Accept")?.includes("text/event-stream") ?? false;
}

// Requests cut by leaving the page fail like a network error; they are not outages.
let leaving = false;

// A failed request that may mean the API is unreachable: not one the caller
// aborted or timed out, and not one cut by the page unloading.
export function isNetworkOutage(error: unknown, signal?: AbortSignal | null): boolean {
    if (leaving || signal?.aborted) return false;
    return !(error instanceof DOMException && (error.name === "AbortError" || error.name === "TimeoutError"));
}

// Wraps fetch so every call to the API feeds the status store. Only normal API
// calls count: streams, aborted requests and 4xx answers are not outages. A 404 of an event
// call is passed on to the event-gone check. A read the server shed (429, or 503 with
// Retry-After) is asked again with backoff first; only the final answer counts.
// The request id of the latest 5xx answer (X-Request-ID, which the backend journals with the error), so
// an error page can show a reference number. Empty when the header is not exposed to the browser (CORS).
let lastServerError: {requestId: string; at: number} | null = null;
const REQUEST_ID_TTL_MS = 5 * 60_000;

export function lastServerErrorRequestId(): string | null {
    return lastServerError && Date.now() - lastServerError.at < REQUEST_ID_TTL_MS ? lastServerError.requestId : null;
}

// Two rules for every read of the API. A refusal or a broken connection is shown soon: the repeats of a shed read stop
// within this budget. A read that is only slow (a weak network) may take far longer before it counts as failed.
export const REPEAT_BUDGET_MS = 8_000;
export const READ_DEADLINE_MS = 30_000;
// Reports, analytics and exports are made on request: no limit on them. Files and uploads are not JSON reads.
const LONG_READ = /analytics|report|export/;

function withDeadline(input: RequestInfo | URL, init: RequestInit | undefined, method: string, signal: AbortSignal | null | undefined) {
    const accept = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("Accept") ?? "";
    if (method.toUpperCase() !== "GET" || !accept.includes("application/json") || LONG_READ.test(new URL(requestURL(input)).pathname)) return {init, signal, expired: () => false, done: () => {}};
    const controller = new AbortController();
    let expired = false;
    const stop = () => controller.abort(signal?.reason);
    if (signal?.aborted) stop(); else signal?.addEventListener("abort", stop, {once: true});
    const timer = setTimeout(() => { expired = true; controller.abort(new DOMException("The API did not answer in time.", "TimeoutError")); }, READ_DEADLINE_MS);
    // The caller's own abort stays wired for the body; only the clock stops at the answer.
    return {init: {...init, signal: controller.signal}, signal: controller.signal, expired: () => expired, done: () => clearTimeout(timer)};
}

export function trackApiFetch(fetchImpl: typeof fetch, origin = apiOrigin): typeof fetch {
    return async (input, init) => {
        if (!origin || !requestURL(input).startsWith(origin) || isStreamRequest(input, init)) return fetchImpl(input, init);
        const signal = init?.signal ?? (input instanceof Request ? input.signal : null);
        const method = init?.method ?? (input instanceof Request ? input.method : "GET");
        const read = withDeadline(input, init, method, signal);
        try {
            const response = await fetchWithOverloadRetry(() => fetchImpl(input, read.init), {method, signal: read.signal, budgetMs: REPEAT_BUDGET_MS});
            const stream = response.headers.get("Content-Type")?.includes("text/event-stream") ?? false;
            const requestId = response.status >= 500 ? response.headers.get("X-Request-ID") : null;
            // A 5xx with X-Request-ID is our backend answering with an error (journaled): a 500 page, not an outage.
            // An overload answer (429, or 503 with Retry-After) is a busy server that answered: never an outage.
            if (!stream && isUnavailableStatus(response.status) && !requestId && !isOverloadResponse(response)) reportServiceUnavailable();
            if (requestId) lastServerError = {requestId, at: Date.now()};
            if (response.status === 404 && isEventSelfRequest(requestURL(input), origin)) void reportEventNotFound(origin, fetchImpl);
            return response;
        } catch (error) {
            if (read.expired() || isNetworkOutage(error, signal)) reportServiceUnavailable();
            throw error;
        } finally {
            read.done();
        }
    };
}

// Short backend restarts must not flash the modal: after the first failure the
// gate waits, probes, waits again and probes again; only when every probe fails
// (about 30 s in all) does the outage show.
export const OUTAGE_GRACE_MS = 15_000;
export const OUTAGE_GRACE_PROBES = 2;

// Runs the grace period for a "suspect" status: one probe per OUTAGE_GRACE_MS, a
// success reports the API as available, and only the last failed probe confirms
// the outage. Returns a cancel function.
export function startOutageGrace(probe: () => Promise<boolean>): () => void {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const step = (left: number) => {
        timer = setTimeout(async () => {
            const ok = await probe();
            if (cancelled) return;
            if (ok) reportServiceAvailable();
            else if (left > 1) step(left - 1);
            else confirmServiceUnavailable();
        }, OUTAGE_GRACE_MS);
    };
    step(OUTAGE_GRACE_PROBES);
    return () => {
        cancelled = true;
        clearTimeout(timer);
    };
}

// Long enough for a slow answer over a busy connection; a hung API still fails.
const PROBE_TIMEOUT_MS = 10_000;

// The recovery probe: session validation answers below 500 for everyone (200
// signed in, 401 anonymous) once the API and its storage respond. It goes to the
// API origin like every other call. An overload answer (429, or 503 with Retry-After) is a busy API that answered: reachable.
export async function probeService(origin = apiOrigin): Promise<boolean> {
    if (!origin) return false;
    try {
        const response = await fetch(`${origin}/api/auth/me`, {
            credentials: "include", cache: "no-store", headers: {Accept: "application/json"}, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
        });
        return !isUnavailableStatus(response.status) || isOverloadResponse(response);
    } catch {
        return false;
    }
}

let tracking = false;

// The API calls live in many modules with plain fetch; one wrapper installed in the
// browser covers all of them.
export function installServiceStatusTracking(): void {
    if (tracking || typeof window === "undefined") return;
    tracking = true;
    window.addEventListener("pagehide", () => { leaving = true; });
    window.addEventListener("pageshow", () => { leaving = false; });
    window.fetch = trackApiFetch(window.fetch.bind(window));
}

// A failed request that means the API is unreachable: fetch rejects with a
// TypeError on network failure; a 5xx carries its status. Only while the store
// holds the failure, so a TypeError from a bug is not taken for an outage.
export function isOutageError(error: unknown, code: number): boolean {
    return isServiceDown() && (error instanceof TypeError || isUnavailableStatus(code));
}

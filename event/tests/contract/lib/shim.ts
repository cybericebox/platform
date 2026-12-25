import http from "node:http";
import fs from "node:fs";
import {execFileSync} from "node:child_process";

// The settings of the run come from `mise run contract`. The API answers only on its own host name and an event site
// is found by the Origin of the request, so the shim sends both and a session cookie of the actor.
const env = (name: string) => { const value = process.env[name]; if (!value) throw new Error(name + " is not set: run through `mise run contract`"); return value; };
export const EVENT_ID = env("CONTRACT_EVENT_ID");
export const TAG = env("CONTRACT_TAG");
const API = new URL(env("CONTRACT_API"));
const accounts = JSON.parse(fs.readFileSync(env("CONTRACT_ACCOUNTS"), "utf8"));
export const COOKIE_NAME: string = accounts.cookieName;

export const names = ["org", "jury", "p1", "p2", "p3"] as const;
export type Actor = (typeof names)[number] | "anon";
export const users: Record<string, {id: string; email: string; cookie: string}> = {};
names.forEach((name, i) => { const a = accounts.accounts[i]; users[name] = {id: a.userId, email: a.email, cookie: a.cookie}; });

let current: Actor = "anon";
export const as = (actor: Actor) => { current = actor; };
export const who = () => current;
export const origin = {value: "https://" + TAG + ".example.test"};

// What each answer of the server was, in order: the report prints the 5xx of the run from it.
export const calls: {actor: Actor; method: string; path: string; status: number}[] = [];

function send(url: URL, init: RequestInit = {}): Promise<Response> {
    const headers: Record<string, string> = {};
    new Headers(init.headers as HeadersInit | undefined).forEach((value, key) => { headers[key] = value; });
    headers.host = "api.example.test";
    if (!headers.origin) headers.origin = origin.value;
    if (current !== "anon") headers.cookie = COOKIE_NAME + "=" + encodeURIComponent(users[current].cookie);
    const body = init.body == null ? undefined : typeof init.body === "string" || init.body instanceof Uint8Array ? init.body : init.body instanceof URLSearchParams ? init.body.toString() : undefined;
    if (body !== undefined) headers["content-length"] = String(Buffer.byteLength(body));
    const actor = current;
    return new Promise((resolve, reject) => {
        const req = http.request({host: API.hostname, port: API.port, path: url.pathname + url.search, method: init.method ?? "GET", headers}, res => {
            const chunks: Buffer[] = [];
            res.on("data", chunk => chunks.push(chunk));
            res.on("end", () => {
                const status = res.statusCode ?? 502;
                calls.push({actor, method: init.method ?? "GET", path: url.pathname, status});
                const out = new Headers();
                for (const [key, value] of Object.entries(res.headers)) if (value !== undefined) out.set(key, Array.isArray(value) ? value.join(", ") : value);
                resolve(new Response(status === 204 || status === 205 || status === 304 ? null : Buffer.concat(chunks), {status, headers: out}));
            });
        });
        req.on("error", reject);
        if (body !== undefined) req.write(body);
        req.end();
    });
}

globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url);
    if (url.hostname !== "api.example.test") return Promise.reject(new Error("the contract tests talk to the API only, not to " + url.hostname));
    return send(url, init);
}) as typeof fetch;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Answer = {status: number; json: any};
// A call outside the typed API functions (what the pages do not call, or what must be refused).
export async function raw(method: string, path: string, body?: unknown): Promise<Answer> {
    const response = await fetch("https://api.example.test" + path, {method, headers: {Accept: "application/json", ...(body === undefined ? {} : {"Content-Type": "application/json"})}, body: body === undefined ? undefined : JSON.stringify(body)});
    let json: unknown = null;
    try { json = JSON.parse(await response.text()); } catch { /* an empty answer */ }
    return {status: response.status, json};
}
// The Data of an answer that must be a success.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function data(answer: Answer, what: string): any {
    if (answer.status >= 300) throw new Error(what + ": " + answer.status + " " + JSON.stringify(answer.json?.Status ?? answer.json).slice(0, 300));
    return answer.json?.Data;
}

// One statement to the throwaway database (what only the database can do: a role, a moment).
export function sql(statement: string): string {
    return execFileSync("docker", ["exec", "-i", env("CONTRACT_DB_CONTAINER"), "psql", "-U", "postgres", "-d", env("CONTRACT_DB_NAME"), "-At", "-c", statement], {encoding: "utf8"}).trim();
}

export const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
export async function until(what: string, check: () => Promise<boolean>, timeoutMs = 90_000, everyMs = 1000) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) { if (await check()) return; await sleep(everyMs); }
    throw new Error("timed out waiting for " + what);
}

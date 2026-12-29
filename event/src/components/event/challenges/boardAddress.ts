// Where one stands on «Tasks» is in the address: /challenges is the list, /challenges/<module> an open module,
// /challenges/<module>/<task> a task and /challenges/<module>/legend the module's first screen. A segment is the name
// read in Latin letters and the end of the id: the end finds it, so a renamed module keeps its old links working.
// Filters stay in the query.
import type {BigTask} from "./bigTaskModel";

export const BOARD_ROOT = "/challenges";
export const LEGEND = "legend";
// The module's first screen as the board's state names it (no task has this id).
export const INTRO = "intro";

const LATIN: Record<string, string> = {а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ie", ж: "zh", з: "z", и: "y", і: "i", ї: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ь: "", ю: "iu", я: "ia", ы: "y", э: "e", ё: "e", ъ: ""};
export const readable = (name: string) => Array.from(name.toLowerCase(), letter => LATIN[letter] ?? letter).join("")
    .normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/, "");
// A demonstration's task id carries its selection before a colon; the task's own end tells tasks apart.
const tail = (id: string) => id.slice(id.lastIndexOf(":") + 1).replace(/-/g, "").slice(-8).toLowerCase();
export const segmentOf = (id: string, name: string) => [readable(name), tail(id)].filter(Boolean).join("-");
const names = (segment: string, id: string) => segment === tail(id) || segment.endsWith(`-${tail(id)}`);

export type Place = {module: string | null; q: string | null; /** The address names something the board does not have. */ unknown: boolean};

const onBoard = (pathname: string) => pathname === BOARD_ROOT || pathname.startsWith(`${BOARD_ROOT}/`);
const segments = (pathname: string) => onBoard(pathname) ? pathname.slice(BOARD_ROOT.length).split("/").filter(Boolean) : [];
// Whether the address names a task or the module's first screen: a phone then shows it rather than the list.
export const namesScreen = () => typeof window !== "undefined" && (segments(window.location.pathname).length > 1 );
// The tiles open a task over the board; inside a module's own page the same address keeps that page.
const inModule = () => !!(window.history.state as {cibModule?: boolean} | null)?.cibModule;

export function readPlace(tasks: readonly BigTask[], listView: boolean): Place {
    const none = {module: null, q: null, unknown: false};
    if (typeof window === "undefined") return none;
    const [first, second, ...rest] = segments(window.location.pathname);
    if (!first) return none;
    const task = tasks.find(item => names(first, item.key));
    if (!task || rest.length) return {...none, unknown: true};
    if (!second) return {module: task.key, q: null, unknown: false};
    if (second === LEGEND) return {module: task.key, q: INTRO, unknown: false};
    const question = task.challenges.find(item => names(second, item.EventChallengeID));
    if (!question) return {...none, unknown: true};
    return {module: listView || inModule() ? task.key : null, q: question.EventChallengeID, unknown: false};
}

// The address of a place; a task alone (a tile) stands under its own module.
export function placeAddress(tasks: readonly BigTask[], module: string | null, q: string | null): string {
    const home = tasks.find(item => item.key === module) ?? (q ? tasks.find(item => item.challenges.some(own => own.EventChallengeID === q)) : undefined);
    const question = home?.challenges.find(own => own.EventChallengeID === q);
    const path = !home ? BOARD_ROOT : [BOARD_ROOT, segmentOf(home.key, home.title), q === INTRO ? LEGEND : question ? segmentOf(question.EventChallengeID, question.Snapshot.name) : ""].filter(Boolean).join("/");
    return `${path}${window.location.search}${window.location.hash}`;
}

// How far the history has gone from the list (cibBoard) and from the module's own address (cibTask), so that the
// arrows of the page land on them however many steps were taken.
type Steps = {cibModule?: boolean; cibBoard?: number; cibTask?: number};
const steps = () => (window.history.state ?? {}) as Steps;

// Written without the router's own state, so that the router takes the new address in and asks the server for nothing.
export function writePlace(tasks: readonly BigTask[], module: string | null, q: string | null, how: "push" | "replace") {
    const {cibBoard = 0, cibTask = 0} = steps();
    const step = how === "push" ? 1 : 0;
    const state: Steps = {cibModule: !!module, cibBoard: cibBoard + step, cibTask: q ? cibTask + step : 0};
    window.history[how === "push" ? "pushState" : "replaceState"](state, "", placeAddress(tasks, module, q));
}

// The arrow to the list of modules, and on a phone the arrow from a task to its module's list: back through the steps
// taken, or, on a page opened by a link, a new address in the same entry.
export function leaveToList(tasks: readonly BigTask[]) {
    const {cibBoard = 0} = steps();
    if (cibBoard > 0) window.history.go(-cibBoard); else writePlace(tasks, null, null, "replace");
}
export function leaveToModule(tasks: readonly BigTask[], module: string) {
    const {cibTask = 0} = steps();
    if (cibTask > 0) window.history.go(-cibTask); else writePlace(tasks, module, null, "replace");
}

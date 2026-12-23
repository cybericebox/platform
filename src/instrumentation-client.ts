import {routeStarted} from "@/utils/routeWait";

// Next calls this when a client navigation begins (a link, router.push, «back»).
export function onRouterTransitionStart(url: string) {
    routeStarted(url);
}

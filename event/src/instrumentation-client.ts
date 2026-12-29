import {routeStarted} from "@/utils/routeWait";
import { scrubAddress } from "@ui/security/scrubAddress"

// Next calls this when a client navigation begins (a link, router.push, «back»).
export function onRouterTransitionStart(url: string) {
    routeStarted(url);
}

// Before any page module reads the address.
scrubAddress()

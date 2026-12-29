import {requireApiOrigin} from "@/utils/origins";
import {signalsSignedOut} from "@ui/signals/client";
import {clearCachedBrand} from "@/utils/eventBrandCache";
import {clearParticipantPreview} from "@/utils/previewStorage";
export async function signOut(): Promise<void> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/auth/sign-out`, {
        method: "POST", credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (!response.ok) throw new Error(`Sign-out failed: ${response.status}`);
    // Every tab of the site closes its stream of signals.
    signalsSignedOut();
    // The signed-out browser keeps neither the remembered private branding nor the staff read grant.
    clearCachedBrand();
    clearParticipantPreview();
    await fetch("/api/event-session", {method: "DELETE", cache: "no-store", headers: {"Content-Type": "application/json", "x-cib-event-session": "1"}}).catch(() => undefined);
}

"use client";
import {useEffect} from "react";
import {useRouter} from "next/navigation";
import {isNetworkOutage,reportServiceUnavailable} from "@/utils/serviceStatus";
import {jitter} from "@/utils/jitter";
/** The revision covers the content and the schedule, so an open page follows a moved start or finish. A visitor with a
 *  visible tab asks seldom (the answer comes from the server's own one-second cache) and once when the tab becomes
 *  visible again, at most once per minute. An editor previewing with a staff grant asks every few seconds. */
const VISIBLE_CHECK_MIN_GAP_MS=60_000;
const STAFF_PREVIEW_POLL_MS=3_000;
export const VISITOR_POLL_MS=30_000;
export function CommonPageWatcher({revision,page="",staffPreview=false}:{revision:string|null;page?:string;staffPreview?:boolean}) {
    const router=useRouter();
    useEffect(()=>{
        let stopped=false,refreshing=false;
        const controller=new AbortController();
        async function check() {
            if (stopped || refreshing || document.visibilityState==="hidden") return;
            try {
                const response=await fetch(`/api/event-content/revision?page=${encodeURIComponent(page)}`,{cache:"no-store",signal:controller.signal});
                if (stopped) return;
                if (response.status===404) {if (revision!==null) {refreshing=true;router.refresh();} return;}
                if (!response.ok) {
                    if (response.status>=500) reportServiceUnavailable();
                    return;
                }
                const data:unknown=await response.json();
                if (!stopped && typeof data==="object" && data && "Revision" in data && data.Revision!==revision) {refreshing=true;router.refresh();}
            } catch (error) {
                if (!stopped && isNetworkOutage(error,controller.signal)) reportServiceUnavailable();
            }
        }
        let timer:number|undefined;
        function arm() {
            timer=window.setTimeout(()=>{arm();void check();},staffPreview ? STAFF_PREVIEW_POLL_MS:jitter(VISITOR_POLL_MS));
        }
        arm();
        let lastVisibleCheck=-Infinity;
        const visible=()=>{
            if(document.visibilityState==="hidden") return;
            if(!staffPreview) {
                if(Date.now()-lastVisibleCheck<VISIBLE_CHECK_MIN_GAP_MS) return;
                lastVisibleCheck=Date.now();
            }
            void check();
        };
        document.addEventListener("visibilitychange",visible);
        return ()=>{stopped=true;controller.abort();window.clearTimeout(timer);document.removeEventListener("visibilitychange",visible);};
    },[revision,page,router,staffPreview]);
    return null;
}

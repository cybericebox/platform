"use client";

import * as Popover from "@radix-ui/react-popover";
import {Bell, X} from "lucide-react";
import {InboxEmpty} from "@ui/user-menus/InboxEmpty";
import "@ui/user-menus/user-menus.css";
import {useT} from "@/i18n/useT";

// «Вхідні» of the demonstration: in its place at the foot, as a participant has it, with nothing in it and nothing
// asked of the server.
export function DemoInbox() {
    const t = useT();
    // As the participant's: a window beside the menu has no room on a phone, there it opens over the menu.
    const side = typeof window !== "undefined" && window.innerWidth < 768 ? "bottom" : "right";
    return <Popover.Root>
        <Popover.Trigger asChild><button type="button" aria-label={t("inbox.title")} className="ib-admin-side__item">
            <Bell aria-hidden="true" /><span className="ib-admin-side__label">{t("inbox.title")}</span>
        </button></Popover.Trigger>
        <Popover.Portal><Popover.Content align="end" side={side} sideOffset={8} collisionPadding={12} aria-label={t("inbox.title")} className="ib-head ib-head-panel">
            <div className="ib-head-panel__head"><h2>{t("inbox.title")}</h2><Popover.Close aria-label={t("inbox.close")} className="ib-head-x"><X size={16} aria-hidden="true" /></Popover.Close></div>
            <InboxEmpty message={t("inbox.empty")} />
        </Popover.Content></Popover.Portal>
    </Popover.Root>;
}

"use client";

import {useT} from "@/i18n/useT";

export type PageView = "blocks" | "preview";

// A phone shows one of the two: the blocks with their settings, or the preview. A wide screen has both at once.
export function PreviewToggle({view, onChange}: {view: PageView; onChange: (view: PageView) => void}) {
    const t = useT()
    return <button type="button" className="ib-btn event-page-preview-toggle" onClick={() => onChange(view === "preview" ? "blocks" : "preview")}>{t(view === "preview" ? "manage.blocks.preview.back" : "manage.blocks.preview.open")}</button>;
}

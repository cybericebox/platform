"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import {X} from "lucide-react";
import {imageUploadMessage} from "@/api/apiErrors";
import {fitImage} from "@/utils/fitImage";
import {uploadManageBannerImage} from "@/api/manage";
import {liveLogoAccept, liveLogoMaxBytes, uploadLiveLogo, type LiveBrand, type LiveLayout} from "@/api/manageLive";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {EventButton} from "@/components/ui/EventButton";
import {EventFilePicker} from "@/components/ui/EventFilePicker";
import {PanelGroup} from "@/components/event/manage/SidePanel";
import {EventSlider} from "@/components/ui/EventSlider";
import {LiveColorField, LiveField} from "./LiveFields";
import {liveBrandClean, liveBrandStyle, liveBrandWarnings, liveBranded, liveShadeDefault, liveShadeMax} from "../liveBrand";
import {liveLogoURL} from "../liveLayout";

// The background picture is a photograph: it goes up as a page banner does
// (PNG, JPEG, WebP or GIF, shrunk first, at most 5 MB), the logo as a logo.
const bannerAccept = ".png,.jpg,.jpeg,.webp,.gif,image/png,image/jpeg,image/webp,image/gif";
const bannerMaxBytes = 5 * 1024 * 1024;

// One image of the brand (the background picture or the logo): the file
// picker while empty, the picture with a remove button once set.
function BrandImage({label, prompt, pickerLabel, hint, value, disabled, upload: uploadFile, accept, maxBytes, onChange}: {label: string; prompt: string; pickerLabel: string; hint: string; upload: (file: File) => Promise<string>; accept: string; maxBytes: number; value: string | undefined; disabled: boolean; onChange: (value: string | undefined) => void}) {
    const t = useT()
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const src = value ? liveLogoURL(value) : null;
    async function upload(file: File | null) {
        if (!file) return;
        setBusy(true);
        setError(null);
        try {onChange(await uploadFile(await fitImage(file)));}
        catch (failure) {setError(imageUploadMessage(failure, t("manage.live.logos.uploadError")));}
        finally {setBusy(false);}
    }
    return <LiveField label={label} error={error}>
        {id => src
            ? <div className="event-live-brand-image">
                <span className="event-live-brand-image__preview"><img src={src} alt="" /></span>
                <button className="ib-btn" type="button" disabled={disabled} onClick={() => onChange(undefined)}><X size={14} aria-hidden="true" />{t("manage.live.brand.remove")}</button>
            </div>
            : <EventFilePicker id={id} fileName={null} accept={accept} maxBytes={maxBytes} busy={busy} disabled={disabled}
                prompt={prompt} label={pickerLabel} hint={hint} onFile={file => void upload(file)} />}
    </LiveField>;
}

// The screen's own look: background, text and accent colours, a picture with
// its darkening, the logo. A screen without any of them looks as the event
// theme says.
export function LiveBrandSettings({eventID, event, layout, disabled, canApplyAll, onChange, onApplyAll}: {
    eventID: string; event: PublicEventInfo; layout: LiveLayout; disabled: boolean;
    // False for the only screen of the event: there is nothing to apply to.
    canApplyAll: boolean;
    onChange: (next: LiveLayout) => void; onApplyAll: () => Promise<void>;
}) {
    const t = useT()
    const [busy, setBusy] = useState(false);
    const brand = layout.brand ?? {};
    const style = liveBrandStyle(layout.brand, layout.theme, event) as Record<string, string>;
    const warnings = liveBrandWarnings(layout.brand, layout.theme, event);
    // The colour fields show the colours the screen has now, set or not.
    const shown = {
        background: style["--live-bg"] ?? (layout.theme === "light" ? "#F7F7F9" : event.Theme.Brand.toUpperCase()),
        text: style["--live-ink"] ?? (layout.theme === "light" ? "#16152B" : "#FFFFFF"),
        accent: style["--live-accent"] ?? (layout.theme === "light" ? event.Theme.AccentLight.toUpperCase() : event.Theme.AccentLive.toUpperCase()),
    };
    const set = (patch: Partial<LiveBrand>) => onChange({...layout, brand: liveBrandClean({...brand, ...patch})});
    const withBackground = (patch: Partial<LiveBrand>) => set({background: brand.background ?? shown.background, ...patch});
    return <PanelGroup id="live-brand" title={t("manage.live.brand.title")}><div className="event-live-settings">
        <LiveColorField label={t("manage.live.brand.background")} value={shown.background} disabled={disabled} onChange={background => set({background})} />
        <LiveColorField label={t("manage.live.brand.text")} value={shown.text} disabled={disabled}
            warning={warnings.includes("text") ? t("manage.live.brand.warnText") : undefined} onChange={text => withBackground({text})} />
        <LiveColorField label={t("manage.live.brand.accent")} value={shown.accent} disabled={disabled}
            warning={warnings.includes("accent") ? t("manage.live.brand.warnAccent") : undefined} onChange={accent => withBackground({accent})} />
        <BrandImage label={t("manage.live.brand.image")} prompt={t("manage.live.brand.imagePrompt")} pickerLabel={t("manage.live.brand.imageLabel")} hint={t("manage.live.brand.imageHint")} upload={file => uploadManageBannerImage(eventID, file)} accept={bannerAccept} maxBytes={bannerMaxBytes} value={brand.image} disabled={disabled}
            onChange={image => set({image, shade: image ? brand.shade ?? liveShadeDefault : undefined})} />
        {brand.image && <LiveField label={t("manage.live.brand.shade")} warning={warnings.includes("image") ? t("manage.live.brand.warnImage") : undefined}>
            {() => <div className="event-live-settings__slider">
                <EventSlider min={0} max={liveShadeMax} step={5} value={brand.shade ?? liveShadeDefault} disabled={disabled} ariaLabel={t("manage.live.brand.shade")}
                    valueText={t("manage.live.percent", {value: brand.shade ?? liveShadeDefault})} onValueChange={shade => set({shade})} />
                <output>{t("manage.live.percent", {value: brand.shade ?? liveShadeDefault})}</output>
            </div>}
        </LiveField>}
        <BrandImage label={t("manage.live.brand.logo")} prompt={t("manage.live.logos.pickerPrompt")} pickerLabel={t("manage.live.logos.pickerLabel")} hint={t("manage.live.logos.pickerHint")} upload={file => uploadLiveLogo(eventID, file)} accept={liveLogoAccept} maxBytes={liveLogoMaxBytes} value={brand.logo} disabled={disabled} onChange={logo => set({logo})} />
        <div className="event-live-brand-actions">
            {(liveBranded(layout.brand) || brand.logo) && <button className="ib-btn" type="button" disabled={disabled} onClick={() => onChange({...layout, brand: undefined})}>{t("manage.live.brand.reset")}</button>}
            {canApplyAll && <EventButton className="ib-btn" type="button" disabled={disabled} busy={busy} busyLabel={t("manage.live.brand.applying")}
                onClick={() => {setBusy(true); void onApplyAll().finally(() => setBusy(false));}}>{t("manage.live.brand.applyAll")}</EventButton>}
        </div>
    </div></PanelGroup>;
}
